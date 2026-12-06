
const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");

const {
  createOrder,
  verifyPayment,
  getPaymentStatus,
  createWalletOrder,
  verifyWalletPayment,
} = require("../controllers/paymentController");

/* FOOD PAYMENT */
router.post("/create-order", authMiddleware, createOrder);
router.post("/verify", authMiddleware, verifyPayment);
router.get("/status/:id", authMiddleware, getPaymentStatus);

/* WALLET TOP-UP PAYMENT */
router.post("/wallet/create-order", authMiddleware, createWalletOrder);
router.post("/wallet/verify", authMiddleware, verifyWalletPayment);

module.exports = router;
