import express from "express";
import mongoose from "mongoose";
import Stripe from "stripe";
import Booking from "../models/Booking.js";
import Ticket from "../models/Ticket.js";
import Transaction from "../models/Transaction.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();

let stripeClient = null;
function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("STRIPE_SECRET_KEY is missing in .env");
  }
  if (!stripeClient) {
    stripeClient = new Stripe(key);
  }
  return stripeClient;
}

const escapeRegex = (val = "") =>
  String(val).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const emailRegex = (email = "") => new RegExp(`^${escapeRegex(email)}$`, "i");

// User: Create Stripe PaymentIntent for a single accepted booking
router.post("/create-intent", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const stripe = getStripe();
    const { bookingId } = req.body;
    if (!bookingId || !mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ message: "Invalid booking ID" });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      userEmail: emailRegex(req.user.email),
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    if (booking.status !== "accepted") {
      return res
        .status(400)
        .json({ message: "Only accepted bookings can be paid" });
    }

    if (
      booking.departureDateTime &&
      new Date(booking.departureDateTime) <= new Date()
    ) {
      return res
        .status(400)
        .json({ message: "Departure time has already passed" });
    }

    const amountInCents = Math.round(Number(booking.totalPrice || 0) * 100);
    if (amountInCents <= 0) {
      return res.status(400).json({ message: "Invalid payment amount" });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      metadata: {
        bookingId: String(booking._id),
        ticketId: String(booking.ticketId),
        userEmail: req.user.email,
      },
    });

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: booking.totalPrice,
    });
  } catch (err) {
    console.error("CREATE INTENT ERROR:", err);
    res
      .status(500)
      .json({ message: err.message || "Failed to initialize payment" });
  }
});

// User: Confirm single payment -> mark paid, reduce ticket quantity, save transaction
router.post("/confirm", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const stripe = getStripe();
    const { bookingId, paymentIntentId } = req.body;
    if (
      !bookingId ||
      !mongoose.Types.ObjectId.isValid(bookingId) ||
      !paymentIntentId
    ) {
      return res
        .status(400)
        .json({ message: "Invalid payment confirmation data" });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      userEmail: emailRegex(req.user.email),
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    if (booking.status === "paid") {
      return res.json({ message: "Already paid", booking });
    }
    if (booking.status !== "accepted") {
      return res.status(400).json({ message: "Booking is not accepted" });
    }

    const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (intent.status !== "succeeded") {
      return res.status(400).json({ message: "Payment not completed yet" });
    }

    const updatedTicket = await Ticket.findOneAndUpdate(
      { _id: booking.ticketId, quantity: { $gte: booking.bookingQuantity } },
      { $inc: { quantity: -booking.bookingQuantity } },
      { new: true }
    );
    if (!updatedTicket) {
      return res.status(400).json({ message: "Not enough tickets left" });
    }

    booking.status = "paid";
    booking.transactionId = intent.id;
    booking.paidAt = new Date();
    await booking.save();

    const transaction = await Transaction.create({
      bookingId: booking._id,
      ticketId: booking.ticketId,
      ticketTitle: booking.ticketTitle,
      userEmail: booking.userEmail,
      vendorEmail: booking.vendorEmail,
      amount: booking.totalPrice,
      currency: intent.currency || "usd",
      transactionId: intent.id,
      paymentMethod: "stripe",
      status: "paid",
      paidAt: booking.paidAt,
    });

    res.json({ booking, transaction });
  } catch (err) {
    console.error("CONFIRM PAYMENT ERROR:", err);
    res
      .status(500)
      .json({ message: err.message || "Failed to confirm payment" });
  }
});

// User: Create Stripe PaymentIntent for multiple accepted bookings
router.post(
  "/create-batch-intent",
  verifyJWT,
  requireRole("user"),
  async (req, res) => {
    try {
      const stripe = getStripe();
      const { bookingIds } = req.body;

      if (!Array.isArray(bookingIds) || bookingIds.length === 0) {
        return res
          .status(400)
          .json({ message: "Select at least one booking" });
      }

      const validIds = bookingIds.filter((id) =>
        mongoose.Types.ObjectId.isValid(id)
      );
      if (validIds.length !== bookingIds.length) {
        return res.status(400).json({ message: "Invalid booking ID in list" });
      }

      const bookings = await Booking.find({
        _id: { $in: validIds },
        userEmail: emailRegex(req.user.email),
      });

      if (bookings.length !== validIds.length) {
        return res
          .status(404)
          .json({ message: "One or more bookings were not found" });
      }

      const now = new Date();
      for (const b of bookings) {
        if (b.status !== "accepted") {
          return res.status(400).json({
            message: `"${b.ticketTitle}" is not accepted for payment`,
          });
        }
        if (b.departureDateTime && new Date(b.departureDateTime) <= now) {
          return res.status(400).json({
            message: `Departure time has already passed for "${b.ticketTitle}"`,
          });
        }
      }

      const totalAmount = bookings.reduce(
        (sum, b) => sum + Number(b.totalPrice || 0),
        0
      );
      const amountInCents = Math.round(totalAmount * 100);
      if (amountInCents <= 0) {
        return res.status(400).json({ message: "Invalid payment amount" });
      }

      const paymentIntent = await stripe.paymentIntents.create({
        amount: amountInCents,
        currency: "usd",
        automatic_payment_methods: { enabled: true },
        metadata: {
          bookingIds: JSON.stringify(validIds),
          userEmail: req.user.email,
        },
      });

      res.json({
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        amount: totalAmount,
      });
    } catch (err) {
      console.error("CREATE BATCH INTENT ERROR:", err);
      res
        .status(500)
        .json({ message: err.message || "Batch payment setup failed" });
    }
  }
);

// User: Confirm batch payment -> mark paid, reduce ticket quantities, save transactions
router.post(
  "/confirm-batch",
  verifyJWT,
  requireRole("user"),
  async (req, res) => {
    try {
      const stripe = getStripe();
      const { bookingIds, paymentIntentId } = req.body;

      if (!Array.isArray(bookingIds) || bookingIds.length === 0 || !paymentIntentId) {
        return res
          .status(400)
          .json({ message: "Invalid batch confirmation data" });
      }

      const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
      if (intent.status !== "succeeded") {
        return res.status(400).json({ message: "Payment not completed yet" });
      }

      const bookings = await Booking.find({
        _id: { $in: bookingIds },
        userEmail: emailRegex(req.user.email),
        status: { $in: ["accepted", "paid"] },
      });

      const transactions = [];

      for (const booking of bookings) {
        if (booking.status === "paid") continue;

        const updatedTicket = await Ticket.findOneAndUpdate(
          {
            _id: booking.ticketId,
            quantity: { $gte: booking.bookingQuantity },
          },
          { $inc: { quantity: -booking.bookingQuantity } },
          { new: true }
        );
        if (!updatedTicket) {
          return res.status(409).json({
            message: `Not enough tickets left for "${booking.ticketTitle}"`,
          });
        }

        booking.status = "paid";
        booking.transactionId = intent.id;
        booking.paidAt = new Date();
        await booking.save();

        const tx = await Transaction.create({
          bookingId: booking._id,
          ticketId: booking.ticketId,
          ticketTitle: booking.ticketTitle,
          userEmail: booking.userEmail,
          vendorEmail: booking.vendorEmail,
          amount: booking.totalPrice,
          currency: intent.currency || "usd",
          transactionId: intent.id,
          paymentMethod: "stripe_batch",
          status: "paid",
          paidAt: booking.paidAt,
        });
        transactions.push(tx);
      }

      res.json({
        success: true,
        count: bookings.length,
        transactions,
      });
    } catch (err) {
      console.error("CONFIRM BATCH PAYMENT ERROR:", err);
      res
        .status(500)
        .json({ message: err.message || "Failed to confirm batch payment" });
    }
  }
);

// User: Transaction history
router.get("/transactions", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const transactions = await Transaction.find({
      userEmail: emailRegex(req.user.email),
    }).sort({ createdAt: -1 });
    res.json({ transactions });
  } catch (err) {
    res.status(500).json({ message: "Failed to load transactions" });
  }
});

export default router;