import mongoose from "mongoose";

const ticketSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    fromLocation: { type: String, required: true, trim: true },
    toLocation: { type: String, required: true, trim: true },
    transportType: {
      type: String,
      enum: ["Bus", "Train", "Launch", "Plane"],
      required: true,
    },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 0 },
    departureDateTime: { type: Date, required: true },
    perks: [{ type: String }],
    image: { type: String, required: true },
    vendorName: { type: String, required: true },
    vendorEmail: { type: String, required: true, lowercase: true },
    verificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    isAdvertised: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model("Ticket", ticketSchema);