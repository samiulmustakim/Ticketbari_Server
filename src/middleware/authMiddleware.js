import jwt from "jsonwebtoken";
import User from "../models/User.js";

const JWT_SECRET = process.env.JWT_SECRET || "ticketbari_dev_secret";

export const verifyJWT = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const bearerToken = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;

    const cookieToken = req.cookies?.token || req.cookies?.ticketbari_token || null;
    const token = cookieToken || bearerToken;

    if (!token || token === "null" || token === "undefined") {
      return res.status(401).json({ message: "Unauthorized: Missing token" });
    }

    const decoded = jwt.verify(token, JWT_SECRET);

    const dbUser = await User.findById(decoded.id).select(
      "_id name email role isFraud"
    );
    if (!dbUser) {
      return res.status(401).json({ message: "Unauthorized: User not found" });
    }

    req.user = {
      id: dbUser._id.toString(),
      _id: dbUser._id,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role,
      isFraud: Boolean(dbUser.isFraud),
    };

    next();
  } catch {
    return res.status(401).json({ message: "Unauthorized: Invalid token" });
  }
};