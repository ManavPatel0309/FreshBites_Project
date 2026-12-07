
require("dotenv").config({
  path: require("path").join(__dirname, ".env"),
});
const Razorpay = require("razorpay");

async function testPaymentFetch() {
  try {
    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_SECRET,
    });

    const payment = await razorpay.payments.fetch(
      "pay_U8K4z81GLTbPqW"
    );

    console.log("Payment Fetch: SUCCESS");
    console.log("Payment ID:", payment.id);
    console.log("Order ID:", payment.order_id);
    console.log("Amount:", payment.amount);
    console.log("Method:", payment.method);
    console.log("Status:", payment.status);
    console.log("Captured:", payment.captured);
  } catch (error) {
    console.log("Payment Fetch: FAILED");
    console.log("HTTP Status:", error.statusCode);
    console.log(
      "Error:",
      error.error?.description || error.message
    );
  }
}

testPaymentFetch();
