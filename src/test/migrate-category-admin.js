import "dotenv/config";
import mongoose from "mongoose";
import Category from "../models/category.model.js";
import User from "../models/user.model.js";

const adminEmail = process.argv[2];
if (!adminEmail) {
  console.error("Usage: node scripts/migrate-category-admin.js <admin-email>");
  process.exit(1);
}

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI); // use the env var name from your project

  const admin = await User.findOne({
    email: adminEmail.toLowerCase(),
    role: "SuperAdmin",
  }).select("_id email");
  if (!admin) throw new Error("Admin not found");
  console.log("Using admin:", admin._id.toString(), admin.email);

  // 1. Assign old categories to this admin
  const result = await Category.updateMany(
    { admin_id: { $exists: false } },
    { $set: { admin_id: admin._id } },
  );
  console.log("Categories updated:", result.modifiedCount);

  // 2. Drop the old unique index (skip if it's already gone)
  try {
    await Category.collection.dropIndex("parent_id_1_name_1");
    console.log("Old index dropped");
  } catch (e) {
    console.log("Old index not found, skipping:", e.message);
  }

  // 3. Create the new indexes
  await Category.syncIndexes();
  console.log("Indexes synced");
};

run()
  .catch((err) => {
    console.error("Migration failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
