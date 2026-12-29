import express from "express";
import mongoose from "mongoose";
import Booking from "../models/Booking.js";
import Ticket from "../models/Ticket.js";
import User from "../models/User.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();

const escapeRegex = (val = "") =>
  String(val).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const emailRegex = (email = "") => new RegExp(`^${escapeRegex(email)}$`, "i");

// User: Create booking
router.post("/", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const { ticketId, bookingQuantity, quantity } = req.body;
    const rawQty = bookingQuantity ?? quantity;
    const qty = Number(rawQty);

    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ message: "Invalid booking quantity" });
    }

    if (!ticketId || !mongoose.Types.ObjectId.isValid(ticketId)) {
      return res.status(400).json({ message: "Invalid ticket ID" });
    }

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    if (
      ticket.departureDateTime &&
      new Date(ticket.departureDateTime) <= new Date()
    ) {
      return res
        .status(400)
        .json({ message: "Departure time has already passed" });
    }

    const availableQty = Number(ticket.quantity ?? 0);
    if (availableQty <= 0 || qty > availableQty) {
      return res
        .status(400)
        .json({ message: `Only ${availableQty} tickets available` });
    }

    const dbUser =
      (req.user?.id && (await User.findById(req.user.id))) ||
      (req.user?.email &&
        (await User.findOne({ email: emailRegex(req.user.email) })));

    if (!dbUser) {
      return res.status(401).json({ message: "User account not found" });
    }

    const unitPrice = Number(ticket.price || 0);
    const booking = await Booking.create({
      ticketId: ticket._id,
      ticketTitle: ticket.title,
      ticketImage: ticket.image,
      fromLocation: ticket.fromLocation,
      toLocation: ticket.toLocation,
      departureDateTime: ticket.departureDateTime,
      unitPrice,
      bookingQuantity: qty,
      totalPrice: unitPrice * qty,
      userEmail: dbUser.email,
      userName: dbUser.name,
      vendorEmail: ticket.vendorEmail,
      status: "pending",
    });

    res.status(201).json({ booking });
  } catch (err) {
    console.error("CREATE BOOKING ERROR:", err);
    res.status(400).json({ message: "Failed to create booking" });
  }
});

// User: My booked tickets
router.get("/mine", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const bookings = await Booking.find({
      userEmail: emailRegex(req.user.email),
    }).sort({ createdAt: -1 });
    res.json({ bookings });
  } catch (err) {
    res.status(500).json({ message: "Failed to load bookings" });
  }
});

// Optional: User cancel booking before vendor accepts
router.delete(
  "/:id/cancel",
  verifyJWT,
  requireRole("user"),
  async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ message: "Invalid booking ID" });
      }

      const booking = await Booking.findOne({
        _id: req.params.id,
        userEmail: emailRegex(req.user.email),
      });
      if (!booking) return res.status(404).json({ message: "Booking not found" });
      if (booking.status !== "pending") {
        return res
          .status(400)
          .json({ message: "Only pending bookings can be cancelled" });
      }
      await booking.deleteOne();
      res.json({ message: "Booking cancelled" });
    } catch (err) {
      res.status(500).json({ message: "Failed to cancel booking" });
    }
  }
);

// Vendor: Requested bookings
router.get(
  "/vendor/requests",
  verifyJWT,
  requireRole("vendor"),
  async (req, res) => {
    try {
      const email = String(req.user?.email || "").trim();
      const distinctVendors = await Booking.distinct("vendorEmail");
      const bookings = await Booking.find({
        vendorEmail: emailRegex(email),
      }).sort({ createdAt: -1 });

      console.log(
        "VENDOR REQ:",
        email,
        "| DISTINCT:",
        distinctVendors,
        "| COUNT:",
        bookings.length
      );
      res.json({ bookings });
    } catch (err) {
      console.error("VENDOR REQUESTS ERR:", err);
      res.status(500).json({ message: "Failed to load requested bookings" });
    }
  }
);

// Vendor: Accept or Reject booking
router.patch(
  "/:id/status",
  verifyJWT,
  requireRole("vendor"),
  async (req, res) => {
    try {
      if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        return res.status(400).json({ message: "Invalid booking ID" });
      }

      const { status } = req.body;
      if (!["accepted", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }

      const booking = await Booking.findOne({
        _id: req.params.id,
        vendorEmail: emailRegex(req.user.email),
      });
      if (!booking) return res.status(404).json({ message: "Booking not found" });

      booking.status = status;
      await booking.save();
      res.json({ booking });
    } catch (err) {
      res.status(500).json({ message: "Failed to update booking status" });
    }
  }
);

// Vendor: Revenue overview
router.get(
  "/vendor/revenue",
  verifyJWT,
  requireRole("vendor"),
  async (req, res) => {
    try {
      const filterEmail = emailRegex(req.user.email);
      const [tickets, paidBookings] = await Promise.all([
        Ticket.find({ vendorEmail: filterEmail }),
        Booking.find({ vendorEmail: filterEmail, status: "paid" }),
      ]);

      const totalTicketsAdded = tickets.length;
      const totalTicketsSold = paidBookings.reduce(
        (sum, b) => sum + Number(b.bookingQuantity || 0),
        0
      );
      const totalRevenue = paidBookings.reduce(
        (sum, b) => sum + Number(b.totalPrice || 0),
        0
      );

      res.json({
        totalTicketsAdded,
        totalTicketsSold,
        totalRevenue,
        chartData: [
          { name: "Tickets Added", value: totalTicketsAdded },
          { name: "Tickets Sold", value: totalTicketsSold },
          { name: "Revenue", value: totalRevenue },
        ],
      });
    } catch (err) {
      res.status(500).json({ message: "Failed to load revenue overview" });
    }
  }
);

export default router;