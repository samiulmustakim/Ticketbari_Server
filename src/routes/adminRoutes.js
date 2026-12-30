import express from "express";
import Ticket from "../models/Ticket.js";
import User from "../models/User.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();

// Protect all admin routes
router.use(verifyJWT, requireRole("admin"));

// Manage Tickets: get all tickets
router.get("/tickets", async (req, res) => {
  try {
    const tickets = await Ticket.find().sort({ createdAt: -1 });
    res.json({ tickets });
  } catch (err) {
    res.status(500).json({ message: "Failed to load tickets" });
  }
});

// Approve / Reject ticket
router.patch("/tickets/:id/verify", async (req, res) => {
  try {
    const { status } = req.body;
    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    const update = { verificationStatus: status };
    if (status === "rejected") update.isAdvertised = false;

    const ticket = await Ticket.findByIdAndUpdate(req.params.id, update, {
      new: true,
    });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    res.json({ ticket });
  } catch (err) {
    res.status(500).json({ message: "Failed to verify ticket" });
  }
});

// Bulk update advertised tickets (max 6 at a time) — MUST stay above /:id/advertise
router.patch("/tickets/advertise", async (req, res) => {
  try {
    const { ticketIds } = req.body;
    if (!Array.isArray(ticketIds)) {
      return res.status(400).json({ message: "ticketIds must be an array" });
    }
    if (ticketIds.length > 6) {
      return res
        .status(400)
        .json({ message: "Maximum 6 tickets can be advertised at a time" });
    }

    await Ticket.updateMany({}, { $set: { isAdvertised: false } });

    if (ticketIds.length > 0) {
      await Ticket.updateMany(
        {
          _id: { $in: ticketIds },
          verificationStatus: "approved",
        },
        { $set: { isAdvertised: true } }
      );
    }

    const updated = await Ticket.find({ isAdvertised: true }).sort({
      createdAt: -1,
    });
    res.json({ ok: true, count: updated.length, tickets: updated });
  } catch (err) {
    res.status(500).json({ message: "Failed to update advertised tickets" });
  }
});

// Advertise / Unadvertise single ticket (max 6 at a time)
router.patch("/tickets/:id/advertise", async (req, res) => {
  try {
    const { isAdvertised } = req.body;
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    if (ticket.verificationStatus !== "approved") {
      return res
        .status(400)
        .json({ message: "Only approved tickets can be advertised" });
    }

    if (isAdvertised && !ticket.isAdvertised) {
      const count = await Ticket.countDocuments({ isAdvertised: true });
      if (count >= 6) {
        return res
          .status(400)
          .json({ message: "Maximum 6 tickets can be advertised at a time" });
      }
    }

    ticket.isAdvertised = Boolean(isAdvertised);
    await ticket.save();
    res.json({ ticket });
  } catch (err) {
    res.status(500).json({ message: "Failed to toggle advertise" });
  }
});

// Manage Users: get all users
router.get("/users", async (req, res) => {
  try {
    const users = await User.find().sort({ createdAt: -1 });
    res.json({ users });
  } catch (err) {
    res.status(500).json({ message: "Failed to load users" });
  }
});

// Change user role (admin / vendor)
router.patch("/users/:id/role", async (req, res) => {
  try {
    const { role } = req.body;
    if (!["user", "vendor", "admin"].includes(role)) {
      return res.status(400).json({ message: "Invalid role" });
    }
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { role },
      { new: true }
    );
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ message: "Failed to update role" });
  }
});

// Mark vendor as fraud (hides all their tickets & blocks future adds)
router.patch("/users/:id/fraud", async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.role !== "vendor") {
      return res
        .status(400)
        .json({ message: "Only vendors can be marked as fraud" });
    }

    user.isFraud = true;
    await user.save();

    await Ticket.updateMany(
      { vendorEmail: user.email },
      { $set: { isAdvertised: false } }
    );

    res.json({ user, message: "Vendor marked as fraud" });
  } catch (err) {
    res.status(500).json({ message: "Failed to mark vendor as fraud" });
  }
});

export default router;