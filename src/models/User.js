import mongoose from "mongoose";

const DEFAULT_AVATAR = "https://i.ibb.co/4pDNDk1/avatar.png";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    photoURL: { type: String, default: DEFAULT_AVATAR },
    role: { type: String, enum: ["user", "vendor", "admin"], default: "user" },
    isFraud: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.models.User || mongoose.model("User", userSchema);