import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    photoURL: { type: String, default: "" },
    role: {
      type: String,
      enum: ["user", "vendor", "admin"],
      default: "user",
    },
    isFraud: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema); 