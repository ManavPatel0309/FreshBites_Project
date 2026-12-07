
require("dotenv").config({
  path: require("path").join(__dirname, ".env"),
});

const crypto = require("crypto");

async function testDuplicateWebhook() {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured");
  }

  const body = JSON.stringify({
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: "pay_U8K4z81GLTbPqW",
          order_id: "order_U8K2G06uw19lbV",
        },
      },
    },
  });

  const signature = crypto
    .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(body)
    .digest("hex");

  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await fetch(
      "http://localhost:5000/api/payment/webhook",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-razorpay-signature": signature,
        },
        body,
      }
    );

    console.log(`Attempt ${attempt}`);
    console.log("HTTP Status:", response.status);
    console.log("Response:", await response.text());
  }
}

testDuplicateWebhook().catch(console.error);
