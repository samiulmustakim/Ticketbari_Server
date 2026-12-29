import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },
    ticketId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    ticketTitle: { type: String, required: true },
    userEmail: { type: String, required: true, index: true },
    vendorEmail: { type: String, required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "usd" },
    transactionId: { type: String, required: true, unique: true },
    paymentMethod: { type: String, default: "stripe" },
    status: { type: String, default: "paid" },
    paidAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.model("Transaction", transactionSchema);