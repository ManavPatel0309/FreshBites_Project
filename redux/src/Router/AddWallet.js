
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

const API = process.env.REACT_APP_API || "http://localhost:5000";

const AddWallet = () => {
  const navigate = useNavigate();

  const [amount, setAmount] = useState("");
  const [currentBalance, setCurrentBalance] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("token");

    if (!token) {
      navigate("/login");
      return;
    }

    try {
      const user = JSON.parse(localStorage.getItem("user")) || {};
      const balance =
        Number(
          user.walletBalance ??
          localStorage.getItem("walletBalance")
        ) || 0;

      setCurrentBalance(balance);
    } catch {
      setCurrentBalance(
        Number(localStorage.getItem("walletBalance")) || 0
      );
    }
  }, [navigate]);

  const loadRazorpay = () => {
    return new Promise((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }

      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);

      document.body.appendChild(script);
    });
  };

  const handleAddMoney = async (e) => {
    e.preventDefault();

    if (loading) return;

    const money = Number(amount);
    const token = localStorage.getItem("token");

    if (!token) {
      navigate("/login");
      return;
    }

    if (!Number.isFinite(money) || money < 1 || money > 50000) {
      alert("Enter an amount between ₹1 and ₹50,000");
      return;
    }

    try {
      setLoading(true);

      // Step 1: Ask backend to create a Razorpay wallet order.
      const orderResponse = await fetch(
        `${API}/api/payment/wallet/create-order`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ amount: money }),
        }
      );

      const orderData = await orderResponse.json();

      if (!orderResponse.ok || !orderData.success) {
        throw new Error(
          orderData.message || "Unable to create payment order"
        );
      }

      const razorpayOrder = orderData.razorpayOrder;

      if (!razorpayOrder?.id || !orderData.keyId) {
        throw new Error("Invalid payment order response");
      }

      // Step 2: Load Razorpay Checkout.
      const loaded = await loadRazorpay();

      if (!loaded) {
        throw new Error("Razorpay Checkout could not be loaded");
      }

      // Step 3: Open Razorpay's secure payment interface.
      const options = {
        key: orderData.keyId,
        amount: razorpayOrder.amount,
        currency: razorpayOrder.currency,
        name: "Fresh Bites",
        description: "Wallet Top-up",
        order_id: razorpayOrder.id,

        handler: async function (paymentResponse) {
          try {
            const verifyResponse = await fetch(
              `${API}/api/payment/wallet/verify`,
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
              alert(
                verifyData.message ||
                "Payment verification failed. Contact support before retrying."
              );
              return;
            }

            const newBalance = Number(verifyData.walletBalance);

            setCurrentBalance(newBalance);
            localStorage.setItem(
              "walletBalance",
              String(newBalance)
            );

            try {
              const oldUser =
                JSON.parse(localStorage.getItem("user")) || {};

              localStorage.setItem(
                "user",
                JSON.stringify({
                  ...oldUser,
                  walletBalance: newBalance,
                })
              );
            } catch {
              // The verified balance is still stored separately.
            }

            window.dispatchEvent(new Event("profileUpdated"));
            window.dispatchEvent(new Event("walletUpdated"));

            alert("Wallet payment verified successfully!");
            navigate("/profile");
          } catch (error) {
            console.error("Wallet verification error:", error);
            alert(
              "Payment verification could not be completed. Contact support before retrying."
            );
          }
        },

        modal: {
          ondismiss: function () {
            setLoading(false);
          },
        },

        theme: {
          color: "#e63946",
        },
      };

      const razorpay = new window.Razorpay(options);

      razorpay.on("payment.failed", function (response) {
        console.error(
          "Razorpay payment failed:",
          response.error?.description
        );

        alert(
          response.error?.description || "Payment failed"
        );

        setLoading(false);
      });

      razorpay.open();
    } catch (error) {
      console.error("Wallet top-up error:", error);
      alert(error.message || "Unable to start wallet payment");
      setLoading(false);
    }
  };

  return (
    <div className="add-wallet-container">
      <div className="add-wallet-box">
        <h2>Add Money to Wallet</h2>

        <div className="wallet-balance">
          <h3>Current Wallet Balance</h3>
          <h2>₹{currentBalance.toFixed(2)}</h2>
        </div>

        <form onSubmit={handleAddMoney}>
          <label htmlFor="walletAmount">
            Enter Amount (₹)
          </label>

          <input
            id="walletAmount"
            type="number"
            placeholder="Enter amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            min="1"
            max="50000"
            step="0.01"
            required
            disabled={loading}
          />

          <p>
            Pay securely using UPI, Credit Card, Debit Card
            or other available Razorpay methods.
          </p>

          <button
            type="submit"
            className="pay-now-btn"
            disabled={loading}
          >
            {loading
              ? "Processing..."
              : `Continue to Payment ₹${Number(amount || 0).toFixed(2)}`}
          </button>
        </form>
      </div>
    </div>
  );
};

export default AddWallet;
