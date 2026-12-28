import express from "express";
import Stripe from "stripe";
import Booking from "../models/Booking.js";
import Ticket from "../models/Ticket.js";
import Transaction from "../models/Transaction.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();
const getStripe = () => new Stripe(process.env.STRIPE_SECRET_KEY);

// Create Stripe Payment Intent for an accepted booking
router.post("/create-intent", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const { bookingId } = req.body;
    const booking = await Booking.findOne({
      _id: bookingId,
      userEmail: req.user.email,
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.status !== "accepted") {
      return res.status(400).json({ message: "Booking is not accepted for payment" });
    }
    if (new Date(booking.departureDateTime) <= new Date()) {
      return res
        .status(400)
        .json({ message: "Cannot pay after departure time has passed" });
    }

    const amountInCents = Math.round(booking.totalPrice * 100);
    const stripe = getStripe();
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      metadata: {
        bookingId: booking._id.toString(),
        userEmail: req.user.email,
      },
    });

    res.json({ clientSecret: paymentIntent.client_secret, amount: booking.totalPrice });
  } catch (err) {
    res.status(500).json({ message: "Payment intent failed", error: err.message });
  }
});

// Confirm payment: mark booking paid, reduce ticket quantity, save transaction
router.post("/confirm", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const { bookingId, transactionId } = req.body;
    const booking = await Booking.findOne({
      _id: bookingId,
      userEmail: req.user.email,
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.status === "paid") {
      return res.status(400).json({ message: "Booking already paid" });
    }

    booking.status = "paid";
    await booking.save();

    await Ticket.findByIdAndUpdate(booking.ticketId, {
      $inc: { quantity: -booking.bookingQuantity },
    });

    const transaction = await Transaction.create({
      bookingId: booking._id,
      ticketId: booking.ticketId,
      ticketTitle: booking.ticketTitle,
      userEmail: req.user.email,
      transactionId,
      amount: booking.totalPrice,
      paymentDate: new Date(),
    });

    res.json({ booking, transaction });
  } catch (err) {
    res.status(500).json({ message: "Failed to confirm payment", error: err.message });
  }
});

// User: Transaction history
router.get("/transactions", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const transactions = await Transaction.find({
      userEmail: req.user.email,
    }).sort({ paymentDate: -1 });
    res.json({ transactions });
  } catch (err) {
    res.status(500).json({ message: "Failed to load transactions" });
  }
});

export default router;