// /api/wallet.js — Wallet feature deprecated; returns 200 disabled cleanly (prevents Vercel 4xx noise)
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(200).end();
  return res.status(200).json({
    ok: false,
    disabled: true,
    error: "Customer Wallet বন্ধ আছে। কোর্স কিনতে সরাসরি অনলাইন পেমেন্ট ব্যবহার করুন।",
  });
};
