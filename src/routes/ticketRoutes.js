import express from "express";
import mongoose from "mongoose";
import Ticket from "../models/Ticket.js";
import User from "../models/User.js";
import { verifyJWT } from "../middleware/authMiddleware.js";
import { requireRole } from "../middleware/roleMiddleware.js";

const router = express.Router();

// Helper: get emails of fraud vendors so their tickets stay hidden
const getFraudVendorEmails = async () => {
  const fraudVendors = await User.find({ isFraud: true }).select("email");
  return fraudVendors
    .map((v) => String(v.email || "").trim().toLowerCase())
    .filter(Boolean);
};

const buildApprovedFilter = (fraudEmails) => {
  const filter = {
    $and: [
      {
        $or: [{ verificationStatus: "approved" }, { status: "approved" }],
      },
      {
        $nor: [{ vendorFraud: true }, { isVendorFraud: true }],
      },
    ],
  };

  if (fraudEmails.length > 0) {
    filter.$and.push({
      $or: [
        { vendorEmail: { $nin: fraudEmails } },
        { vendorEmail: { $exists: false } },
        { vendorEmail: "" },
        { vendorEmail: null },
      ],
    });
  }

  return filter;
};

// Public: Advertised tickets (up to 6 approved, non-fraud)
router.get("/advertised", async (req, res) => {
  try {
    const fraudEmails = await getFraudVendorEmails();
    const filter = {
      ...buildApprovedFilter(fraudEmails),
      isAdvertised: true,
    };

    const tickets = await Ticket.find(filter)
      .sort({ updatedAt: -1, createdAt: -1 })
      .limit(6);

    res.json({ tickets });
  } catch (err) {
    console.error("ADVERTISED TICKETS ERROR:", err);
    res.status(500).json({ message: "Failed to load advertised tickets" });
  }
});

// Public: Latest tickets (up to 8 approved, non-fraud)
router.get("/latest", async (req, res) => {
  try {
    const fraudEmails = await getFraudVendorEmails();
    const filter = buildApprovedFilter(fraudEmails);

    const tickets = await Ticket.find(filter)
      .sort({ createdAt: -1 })
      .limit(8);

    res.json({ tickets });
  } catch (err) {
    console.error("LATEST TICKETS ERROR:", err);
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
      transportType = "",
      sort = "",
      status = "",
      page = 1,
      limit = 6,
    } = req.query;

    const fraudEmails = await getFraudVendorEmails();
    const normalizedStatus = String(status || "approved").trim().toLowerCase();

    const conditions = [];

    if (normalizedStatus === "all") {
      // No status restriction
    } else if (normalizedStatus === "approved") {
      conditions.push({
        $or: [{ verificationStatus: "approved" }, { status: "approved" }],
      });
      conditions.push({
        $nor: [{ vendorFraud: true }, { isVendorFraud: true }],
      });
      if (fraudEmails.length > 0) {
        conditions.push({
          $or: [
            { vendorEmail: { $nin: fraudEmails } },
            { vendorEmail: { $exists: false } },
            { vendorEmail: "" },
            { vendorEmail: null },
          ],
        });
      }
    } else {
      conditions.push({
        $or: [
          { verificationStatus: normalizedStatus },
          { status: normalizedStatus },
        ],
      });
    }

    const fromVal = String(from || "").trim();
    if (fromVal) {
      conditions.push({
        $or: [
          { fromLocation: { $regex: fromVal, $options: "i" } },
          { from: { $regex: fromVal, $options: "i" } },
        ],
      });
    }

    const toVal = String(to || "").trim();
    if (toVal) {
      conditions.push({
        $or: [
          { toLocation: { $regex: toVal, $options: "i" } },
          { to: { $regex: toVal, $options: "i" } },
        ],
      });
    }

    const typeVal = String(type || transportType || "").trim();
    if (typeVal && typeVal.toLowerCase() !== "all") {
      conditions.push({
        transportType: { $regex: `^${typeVal}$`, $options: "i" },
      });
    }

    const filter = conditions.length > 0 ? { $and: conditions } : {};

    let sortOption = { createdAt: -1 };
    if (sort === "lowToHigh" || sort === "price_asc") sortOption = { price: 1 };
    if (sort === "highToLow" || sort === "price_desc") sortOption = { price: -1 };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 6));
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
    console.error("GET TICKETS ERROR:", err);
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

// Public: Ticket details (no verifyJWT so See Details works without token errors)
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid ticket ID" });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    res.json({ ticket });
  } catch (err) {
    console.error("GET TICKET BY ID ERROR:", err);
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
      from,
      toLocation,
      to,
      transportType,
      price,
      quantity,
      departureDateTime,
      departureDate,
      perks,
      image,
    } = req.body;

    const finalFrom = String(fromLocation || from || "").trim();
    const finalTo = String(toLocation || to || "").trim();
    const finalDeparture = departureDateTime || departureDate;

    const ticket = await Ticket.create({
      title,
      fromLocation: finalFrom,
      toLocation: finalTo,
      from: finalFrom,
      to: finalTo,
      transportType,
      price: Number(price),
      quantity: Number(quantity),
      departureDateTime: new Date(finalDeparture),
      departureDate: new Date(finalDeparture),
      perks: Array.isArray(perks) ? perks : [],
      image,
      vendorName: vendor.name,
      vendorEmail: vendor.email,
      verificationStatus: "pending",
      status: "pending",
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
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid ticket ID" });
    }

    const ticket = await Ticket.findOne({
      _id: req.params.id,
      vendorEmail: req.user.email,
    });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    const currentStatus = ticket.verificationStatus || ticket.status;
    if (currentStatus === "rejected") {
      return res.status(403).json({ message: "Rejected tickets cannot be updated" });
    }

    const allowed = [
      "title",
      "fromLocation",
      "from",
      "toLocation",
      "to",
      "transportType",
      "price",
      "quantity",
      "departureDateTime",
      "departureDate",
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
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid ticket ID" });
    }

    const ticket = await Ticket.findOne({
      _id: req.params.id,
      vendorEmail: req.user.email,
    });
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    const currentStatus = ticket.verificationStatus || ticket.status;
    if (currentStatus === "rejected") {
      return res.status(403).json({ message: "Rejected tickets cannot be deleted" });
    }

    await ticket.deleteOne();
    res.json({ message: "Ticket deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete ticket" });
  }
});

export default router;