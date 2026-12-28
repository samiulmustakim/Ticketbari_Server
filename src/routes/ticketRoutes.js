import express from "express";
import Ticket from "../models/Ticket.js";
import User from "../models/User.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();

// Helper: get emails of fraud vendors so their tickets stay hidden
const getFraudVendorEmails = async () => {
  const fraudVendors = await User.find({ isFraud: true }).select("email");
  return fraudVendors.map((v) => v.email);
};

// Public: Advertised tickets (exactly up to 6 approved, non-fraud)
router.get("/advertised", async (req, res) => {
  try {
    const fraudEmails = await getFraudVendorEmails();
    const tickets = await Ticket.find({
      verificationStatus: "approved",
      isAdvertised: true,
      vendorEmail: { $nin: fraudEmails },
    })
      .sort({ updatedAt: -1 })
      .limit(6);

    res.json({ tickets });
  } catch (err) {
    res.status(500).json({ message: "Failed to load advertised tickets" });
  }
});

// Public: Latest tickets (6-8 approved, non-fraud)
router.get("/latest", async (req, res) => {
  try {
    const fraudEmails = await getFraudVendorEmails();
    const tickets = await Ticket.find({
      verificationStatus: "approved",
      vendorEmail: { $nin: fraudEmails },
    })
      .sort({ createdAt: -1 })
      .limit(8);

    res.json({ tickets });
  } catch (err) {
    res.status(500).json({ message: "Failed to load latest tickets" });
  }
});

// Public: All approved tickets (Search, Filter, Sort, Pagination)
router.get("/", async (req, res) => {
  try {
    const {
      from = "",
      to = "",
      type = "",
      sort = "",
      page = 1,
      limit = 6,
    } = req.query;

    const fraudEmails = await getFraudVendorEmails();
    const filter = {
      verificationStatus: "approved",
      vendorEmail: { $nin: fraudEmails },
    };

    if (from.trim()) {
      filter.fromLocation = { $regex: from.trim(),$options: "i" };
    }
    if (to.trim()) {
      filter.toLocation = { $regex: to.trim(),$options: "i" };
    }
    if (type && type !== "All") {
      filter.transportType = type;
    }

    let sortOption = { createdAt: -1 };
    if (sort === "lowToHigh") sortOption = { price: 1 };
    if (sort === "highToLow") sortOption = { price: -1 };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(20, parseInt(limit, 10) || 6));
    const skip = (pageNum - 1) * limitNum;

    const [tickets, total] = await Promise.all([
      Ticket.find(filter).sort(sortOption).skip(skip).limit(limitNum),
      Ticket.countDocuments(filter),
    ]);

    res.json({
      tickets,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load tickets" });
  }
});

// Vendor: My added tickets
router.get("/vendor/mine", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const tickets = await Ticket.find({ vendorEmail: req.user.email }).sort({
      createdAt: -1,
    });
    res.json({ tickets });
  } catch (err) {
    res.status(500).json({ message: "Failed to load vendor tickets" });
  }
});

// Protected: Ticket details
router.get("/:id", verifyJWT, async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    res.json({ ticket });
  } catch (err) {
    res.status(500).json({ message: "Failed to load ticket details" });
  }
});

// Vendor: Add ticket (blocked if marked as fraud)
router.post("/", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const vendor = await User.findOne({ email: req.user.email });
    if (!vendor || vendor.isFraud) {
      return res
        .status(403)
        .json({ message: "Fraud vendors cannot add new tickets" });
    }

    const {
      title,
      fromLocation,
      toLocation,
      transportType,
      price,
      quantity,
      departureDateTime,
      perks,
      image,
    } = req.body;

    const ticket = await Ticket.create({
      title,
      fromLocation,
      toLocation,
      transportType,
      price: Number(price),
      quantity: Number(quantity),
      departureDateTime: new Date(departureDateTime),
      perks: Array.isArray(perks) ? perks : [],
      image,
      vendorName: vendor.name,
      vendorEmail: vendor.email,
      verificationStatus: "pending",
      isAdvertised: false,
    });

    res.status(201).json({ ticket });
  } catch (err) {
    res.status(400).json({ message: "Failed to add ticket", error: err.message });
  }
});

// Vendor: Update ticket (disabled if rejected)
router.patch("/:id", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const ticket = await Ticket.findOne({
      _id: req.params.id,
      vendorEmail: req.user.email,
    });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    if (ticket.verificationStatus === "rejected") {
      return res.status(403).json({ message: "Rejected tickets cannot be updated" });
    }

    const allowed = [
      "title",
      "fromLocation",
      "toLocation",
      "transportType",
      "price",
      "quantity",
      "departureDateTime",
      "perks",
      "image",
    ];
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        ticket[key] = req.body[key];
      }
    }

    await ticket.save();
    res.json({ ticket });
  } catch (err) {
    res.status(400).json({ message: "Failed to update ticket" });
  }
});

// Vendor: Delete ticket (disabled if rejected)
router.delete("/:id", verifyJWT, requireRole("vendor"), async (req, res) => {
  try {
    const ticket = await Ticket.findOne({
      _id: req.params.id,
      vendorEmail: req.user.email,
    });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    if (ticket.verificationStatus === "rejected") {
      return res.status(403).json({ message: "Rejected tickets cannot be deleted" });
    }

    await ticket.deleteOne();
    res.json({ message: "Ticket deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete ticket" });
  }
});

export default router;