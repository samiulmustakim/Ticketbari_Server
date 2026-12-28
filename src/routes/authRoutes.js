import express from "express";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { verifyJWT } from "../middleware/authMiddleware.js";

const router = express.Router();

// Register/Sync user from BetterAuth & issue JWT
router.post("/sync", async (req, res) => {
  try {
    const { name, email, photoURL } = req.body;
    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const normalizedEmail = email.toLowerCase().trim();
    let user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      user = await User.create({
        name: name || normalizedEmail.split("@")[0],
        email: normalizedEmail,
        photoURL: photoURL || "",
        role: "user",
      });
    } else if (photoURL && !user.photoURL) {
      user.photoURL = photoURL;
      await user.save();
    }

    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({ token, user });
  } catch (err) {
    res.status(500).json({ message: "Auth sync failed", error: err.message });
  }
});

// Get current logged-in user profile (for page reload persistence)
router.get("/me", verifyJWT, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-__v");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json({ user });
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch profile" });
  }
});

export default router;