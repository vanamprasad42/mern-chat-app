const getJwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    console.warn("WARNING: JWT_SECRET is not set. Using fallback secret; set JWT_SECRET in production.");
    return "mern_chat_fallback_secret_change_me";
  }
  return process.env.JWT_SECRET;
};

module.exports = { getJwtSecret };
