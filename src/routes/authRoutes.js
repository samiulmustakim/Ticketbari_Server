import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";

const router = express.Router();

const DEFAULT_AVATAR = "https://i.ibb.co/4pDNDk1/avatar.png";
const JWT_SECRET = process.env.JWT_SECRET || "ticketbari_dev_secret";

function signToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, {
    expiresIn: "7d",
  });
}

function setAuthCookie(res, token) {
  res.cookie("token", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function sanitizeUser(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    photoURL: user.photoURL || DEFAULT_AVATAR,
    role: user.role || "user",
    isFraud: Boolean(user.isFraud),
  };
}

// Register new user
router.post("/register", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const photoURL =
      String(req.body?.photoURL || req.body?.image || "").trim() || DEFAULT_AVATAR;

    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ message: "Name, email, and password are required." });
    }

    if (password.length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters." });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ message: "Email already registered." });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const createdUser = await User.create({
      name,
      email,
      password: hashedPassword,
      photoURL,
      role: "user",
      isFraud: false,
    });

    const verifiedUser = await User.findById(createdUser._id).select("+password");
    if (!verifiedUser?.password) {
      console.error("REGISTER WARNING: Password was not persisted for", email, {
        db: mongoose.connection.name,
        collection: User.collection.name,
      });
      return res.status(500).json({
        message: "Account created without password hash. Check User model schema.",
      });
    }

    const token = signToken(createdUser);
    setAuthCookie(res, token);

    return res.status(201).json({
      message: "Registration successful.",
      token,
      user: sanitizeUser(createdUser),
    });
  } catch (err) {
    console.error("REGISTER ERROR:", err);
    return res
      .status(500)
      .json({ message: err?.message || "Failed to register user." });
  }
});

// Login with email & password
router.post("/login", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Email and password are required." });
    }

    const user = await User.findOne({ email }).select("+password");
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    if (typeof user.password !== "string" || user.password.length === 0) {
      console.error("LOGIN NO PASSWORD:", {
        email,
        db: mongoose.connection.name,
        collection: User.collection.name,
        userId: user._id,
      });
      return res.status(401).json({
        message:
          "This account has no password set. Please use Google sign-in or register again.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.status(200).json({
      message: "Login successful.",
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error("LOGIN ERROR:", err);
    return res
      .status(500)
      .json({ message: err?.message || "Failed to login." });
  }
});

// BetterAuth / Google OAuth sync
router.post("/google-sync", async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim() || email.split("@")[0];
    const photoURL =
      String(req.body?.photoURL || req.body?.image || "").trim() || DEFAULT_AVATAR;

    if (!email || !email.includes("@")) {
      return res.status(400).json({ message: "Valid email is required." });
    }

    let user = await User.findOne({ email }).select("+password");

    if (!user) {
      const randomSecret = await bcrypt.hash(
        `${email}_${Date.now()}_${Math.random()}`,
        10
      );
      user = await User.create({
        name,
        email,
        password: randomSecret,
        photoURL,
        role: "user",
        isFraud: false,
      });
    } else if (photoURL && photoURL !== DEFAULT_AVATAR && user.photoURL === DEFAULT_AVATAR) {
      user.photoURL = photoURL;
      await user.save();
    }

    const token = signToken(user);
    setAuthCookie(res, token);

    return res.status(200).json({
      message: "Google sync successful.",
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error("GOOGLE SYNC ERROR:", err);
    return res
      .status(500)
      .json({ message: err?.message || "Google sync failed." });
  }
});

// Current authenticated user
router.get("/me", async (req, res) => {
  try {
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;
    const token = req.cookies?.token || bearerToken;

    if (!token) {
      return res.status(401).json({ message: "Unauthorized." });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ message: "User not found." });
    }

    return res.status(200).json({ user: sanitizeUser(user) });
  } catch {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
});

// Logout
router.post("/logout", (req, res) => {
  res.clearCookie("token", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res.status(200).json({ message: "Logged out successfully." });
});

export default router;