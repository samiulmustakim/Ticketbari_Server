import express from "express";
import Booking from "../models/Booking.js";
import Ticket from "../models/Ticket.js";
import User from "../models/User.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();

// User: Create booking
router.post("/", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const { ticketId, bookingQuantity } = req.body;
    const qty = Number(bookingQuantity);

    if (!qty || qty < 1) {
      return res.status(400).json({ message: "Invalid booking quantity" });
    }

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    if (new Date(ticket.departureDateTime) <= new Date()) {
      return res.status(400).json({ message: "Departure time has already passed" });
    }
    if (ticket.quantity === 0 || qty > ticket.quantity) {
      return res
        .status(400)
        .json({ message: `Only ${ticket.quantity} tickets available` });
    }

    const user = await User.findOne({ email: req.user.email });
    const booking = await Booking.create({
      ticketId: ticket._id,
      ticketTitle: ticket.title,
      ticketImage: ticket.image,
      fromLocation: ticket.fromLocation,
      toLocation: ticket.toLocation,
      departureDateTime: ticket.departureDateTime,
      unitPrice: ticket.price,
      bookingQuantity: qty,
      totalPrice: ticket.price * qty,
      userEmail: user.email,
      userName: user.name,
      vendorEmail: ticket.vendorEmail,
      status: "pending",
    });

    res.status(201).json({ booking });
  } catch (err) {
    res.status(400).json({ message: "Failed to create booking" });
  }
});

// User: My booked tickets
router.get("/mine", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const bookings = await Booking.find({ userEmail: req.user.email }).sort({
      createdAt: -1,
    });
    res.json({ bookings });
  } catch (err) {
    res.status(500).json({ message: "Failed to load bookings" });
  }
});

// Optional: User cancel booking before vendor accepts
router.delete("/:id/cancel", verifyJWT, requireRole("user"), async (req, res) => {
  try {
    const booking = await Booking.findOne({
      _id: req.params.id,
      userEmail: req.user.email,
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
});

// Vendor: Requested bookings
router.get("/vendor/requests", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const bookings = await Booking.find({ vendorEmail: req.user.email }).sort({
      createdAt: -1,
    });
    res.json({ bookings });
  } catch (err) {
    res.status(500).json({ message: "Failed to load requested bookings" });
  }
});

// Vendor: Accept or Reject booking
router.patch("/:id/status", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const { status } = req.body;
    if (!["accepted", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    const booking = await Booking.findOne({
      _id: req.params.id,
      vendorEmail: req.user.email,
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    booking.status = status;
    await booking.save();
    res.json({ booking });
  } catch (err) {
    res.status(500).json({ message: "Failed to update booking status" });
  }
});

// Vendor: Revenue overview
router.get("/vendor/revenue", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const [tickets, paidBookings] = await Promise.all([
      Ticket.find({ vendorEmail: req.user.email }),
      Booking.find({ vendorEmail: req.user.email, status: "paid" }),
    ]);

    const totalTicketsAdded = tickets.length;
    const totalTicketsSold = paidBookings.reduce(
      (sum, b) => sum + b.bookingQuantity,
      0
    );
    const totalRevenue = paidBookings.reduce((sum, b) => sum + b.totalPrice, 0);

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
});

export default router;