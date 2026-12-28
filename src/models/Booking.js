import mongoose from "mongoose";

const bookingSchema = new mongoose.Schema(
  {
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "Ticket", required: true },
    ticketTitle: { type: String, required: true },
    ticketImage: { type: String, required: true },
    fromLocation: { type: String, required: true },
    toLocation: { type: String, required: true },
    departureDateTime: { type: Date, required: true },
    unitPrice: { type: Number, required: true },
    bookingQuantity: { type: Number, required: true, min: 1 },
    totalPrice: { type: Number, required: true },
    userEmail: { type: String, required: true, lowercase: true },
    userName: { type: String, required: true },
    vendorEmail: { type: String, required: true, lowercase: true },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected", "paid"],
      default: "pending",
    },
  },
  { timestamps: true }
);

export default mongoose.model("Booking", bookingSchema);