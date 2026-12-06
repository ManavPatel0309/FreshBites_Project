
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { clearCart } from "../Store/cartSlice";

const API_URL =
  process.env.REACT_APP_API || "http://localhost:5000";

const Payment = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const [loading, setLoading] = useState(false);

  const safeJsonParse = (value, fallback) => {
    try {
      return JSON.parse(value) || fallback;
    } catch {
      return fallback;
    }
  };

  const user = safeJsonParse(localStorage.getItem("user"), null);

  const userId = user?.id || user?.email || "guest";

  const pendingOrderKey = `pendingOrder_${userId}`;
  const orderKey = `orders_${userId}`;
  const currentOrderKey = `currentOrder_${userId}`;

  const order =
    safeJsonParse(localStorage.getItem(pendingOrderKey), null) ||
    safeJsonParse(localStorage.getItem("pendingOrder"), null);

  const paymentMethod = String(
    order?.paymentMethod || ""
  ).toLowerCase();

  const loadRazorpayScript = () => {
    return new Promise((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }

      const script = document.createElement("script");

      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;

      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);

      document.body.appendChild(script);
    });
  };

  const saveOrderLocal = (orderData) => {
    const oldOrders = safeJsonParse(
      localStorage.getItem(orderKey),
      []
    );

    const orderId = orderData.orderId || orderData.id;

    const exists = oldOrders.some(
      (item) =>
        Number(item.orderId || item.id) === Number(orderId)
    );

    const updatedOrders = exists
      ? oldOrders.map((item) =>
          Number(item.orderId || item.id) === Number(orderId)
            ? orderData
            : item
        )
      : [...oldOrders, orderData];

    localStorage.setItem(orderKey, JSON.stringify(updatedOrders));
    localStorage.setItem(currentOrderKey, JSON.stringify(orderData));
    localStorage.setItem("currentOrder", JSON.stringify(orderData));
  };

  const handleClearCart = () => {
    dispatch(clearCart());
    localStorage.removeItem("cartItems");
  };

  const handlePayment = async () => {
    if (loading) return;

    try {
      const token = localStorage.getItem("token");

      if (!token) {
        alert("Please login first.");
        navigate("/login");
        return;
      }

      if (
        !order ||
        !Array.isArray(order.cartItems) ||
        order.cartItems.length === 0
      ) {
        alert("No pending order found. Please checkout again.");
        navigate("/cart");
        return;
      }

      if (!["upi", "card"].includes(paymentMethod)) {
        alert("Invalid payment method. Please checkout again.");
        navigate("/cart");
        return;
      }

      setLoading(true);

      // 1. Load Razorpay Checkout.
      const scriptLoaded = await loadRazorpayScript();

      if (!scriptLoaded) {
        throw new Error("Unable to load Razorpay Checkout.");
      }

      // 2. Ask the backend to calculate the trusted amount
      // and create a Razorpay order.
      const createResponse = await fetch(
        `${API_URL}/api/payment/create-order`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            order,
          }),
        }
      );

      const createData = await createResponse.json();

      if (!createResponse.ok || !createData.success) {
        throw new Error(
          createData.message || "Unable to create payment order."
        );
      }

      const razorpayOrder =
        createData.razorpayOrder || createData.order;

      if (!razorpayOrder?.id || !createData.keyId) {
        throw new Error("Invalid Razorpay order response.");
      }

      // 3. Open Razorpay Checkout.
      const options = {
        key: createData.keyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency || "INR",
        name: "Fresh Bites",
        description: "FreshBites Food Order",
        order_id: razorpayOrder.id,

        prefill: {
          name: order.addressData?.name || "",
          contact: order.addressData?.phone || "",
        },

        theme: {
          color: "#e63946",
        },

        modal: {
          ondismiss: () => {
            setLoading(false);
          },
        },

        handler: async (paymentResponse) => {
          try {
            // 4. Verify payment with the backend.
            const verifyResponse = await fetch(
              `${API_URL}/api/payment/verify`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  razorpay_order_id:
                    paymentResponse.razorpay_order_id,

                  razorpay_payment_id:
                    paymentResponse.razorpay_payment_id,

                  razorpay_signature:
                    paymentResponse.razorpay_signature,
                }),
              }
            );

            const verifyData = await verifyResponse.json();

            if (!verifyResponse.ok || !verifyData.success) {
              throw new Error(
                verifyData.message ||
                  "Payment verification failed."
              );
            }

            // 5. Save the backend-confirmed order.
            const backendOrder = verifyData.order;

            if (!backendOrder) {
              throw new Error(
                "Payment verified, but order details were not returned."
              );
            }

            const finalOrder = {
              ...backendOrder,

              orderId:
                backendOrder.orderId || backendOrder.id,

              cartItems:
                backendOrder.cartItems ||
                backendOrder.items ||
                [],

              items:
                backendOrder.items ||
                backendOrder.cartItems ||
                [],

              status:
                backendOrder.status || "Preparing 🍳",

              isActive:
                backendOrder.is_active !== undefined
                  ? Boolean(backendOrder.is_active)
                  : true,

              paymentStatus: "Paid",
              paymentMethod:
                backendOrder.payment_method ||
                paymentMethod,

              orderDate:
                backendOrder.order_date ||
                backendOrder.orderDate ||
                new Date().toISOString(),

              riderName:
                backendOrder.rider_name ||
                backendOrder.riderName ||
                "",

              riderPhone:
                backendOrder.rider_phone ||
                backendOrder.riderPhone ||
                "",

              riderVehicle:
                backendOrder.rider_vehicle ||
                backendOrder.riderVehicle ||
                "",
            };

            saveOrderLocal(finalOrder);

            // Clear pending order only after backend verification.
            localStorage.removeItem(pendingOrderKey);
            localStorage.removeItem("pendingOrder");

            handleClearCart();

            window.dispatchEvent(new Event("orderUpdated"));

            alert(
              "Payment successful! Your FreshBites order has been placed."
            );

            navigate("/tracking");
          } catch (error) {
            console.error("Payment Verification Error:", error);

            alert(
              error.message ||
                "Payment verification failed. Please contact support."
            );

            setLoading(false);
          }
        },
      };

      const razorpay = new window.Razorpay(options);

      razorpay.on("payment.failed", (response) => {
        console.error(
          "Razorpay Payment Failed:",
          response.error
        );

        alert(
          response.error?.description ||
            "Payment failed. Please try again."
        );

        setLoading(false);
      });

      razorpay.open();

    } catch (error) {
      console.error("Payment Error:", error);

      alert(
        error.message || "Unable to process payment."
      );

      setLoading(false);
    }
  };

  if (!order || !order.cartItems?.length) {
    return (
      <div className="payment-page">
        <div className="payment-card">
          <h2>🚫 No Pending Payment</h2>

          <p>Please go back and checkout again.</p>

          <button
            type="button"
            className="pay-now-btn"
            onClick={() => navigate("/cart")}
          >
            Go To Cart
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="payment-page">
      <div className="payment-card">
        <h2>💳 Secure Payment</h2>

        <div className="payment-info">
          <p>
            <strong>Payment Method:</strong>{" "}
            {paymentMethod.toUpperCase()}
          </p>

          <p>
            <strong>Order Amount:</strong>{" "}
            Calculated securely by FreshBites server
          </p>
        </div>

        <div className="card-payment">
          <h3>🔒 Razorpay Secure Checkout</h3>

          <p>
            Complete your payment securely using Razorpay.
          </p>

          <p>
            Your order will be placed only after successful
            payment verification.
          </p>
        </div>

        <button
          type="button"
          className="pay-now-btn"
          onClick={handlePayment}
          disabled={loading}
        >
          {loading
            ? "Processing..."
            : "Pay Securely with Razorpay"}
        </button>

        <p style={{ fontSize: "13px", marginTop: "15px" }}>
          Secure test payment powered by Razorpay.
        </p>
      </div>
    </div>
  );
};

export default Payment;
