
const express = require("express");
const router = express.Router();

const {
  addFood,
  getFoods,
  getFoodById,
  updateFood,
  deleteFood,
} = require("../controllers/foodController");

const adminMiddleware = require("../middleware/adminMiddleware");

// Public routes
router.get("/", getFoods);
router.get("/:id", getFoodById);

// Admin-only routes
router.post("/", adminMiddleware, addFood);
router.put("/:id", adminMiddleware, updateFood);
router.delete("/:id", adminMiddleware, deleteFood);

module.exports = router;
