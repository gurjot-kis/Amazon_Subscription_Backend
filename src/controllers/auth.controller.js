import { sendSuccess } from "../helpers/response.helper.js";
import { AuthService } from "../services/auth.service.js";
import { addToBlacklist } from "../utils/token-blacklist.js";
import {
  ACCOUNT_DEACTIVATED_MESSAGE,
  ACCOUNT_DELETED_MESSAGE,
} from "../utils/user-status.js";

const authErrorStatus = (message) => {
  if (message === "Invalid credentials") return 401;
  if (message === ACCOUNT_DEACTIVATED_MESSAGE) return 403;
  if (message === ACCOUNT_DELETED_MESSAGE) return 404;
  return 400;
};

const buildFailureResponse = (res, code, message) => {
  res.status(code).json({
    success: false,
    code,
    message,
    data: null,
  });
};

const getOtpFromRequest = (req) => {
  let body = req.body;
  if (typeof body === "string" && body.trim()) {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  if (!body || typeof body !== "object") {
    body = {};
  }
  return String(body.otp ?? body.OTP ?? req.query?.otp ?? "").trim();
};

const getPhoneAndCountryCodeFromRequest = (req) => {
  let body = req.body;

  if (typeof body === "string" && body.trim()) {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }

  if (!body || typeof body !== "object") {
    body = {};
  }

  const phone = String(
    body.phone ??
      body.mobile ??
      body.phone_number ??
      body.phoneNumber ??
      req.query?.phone ??
      req.query?.mobile ??
      "",
  ).trim();

  const countryCode = String(
    body.countryCode ??
      body.country_code ??
      req.query?.countryCode ??
      req.query?.country_code ??
      "",
  ).trim();

  return { phone, countryCode };
};

export const AuthController = {
  signup: async (req, res) => {
    try {
      const {
        email,
        password,
        fullName,
        phone,
        countryCode,
        address,
        store_id,
      } = req.body || {};

      const data = await AuthService.signup({
        email,
        password,
        fullName,
        phone,
        countryCode,
        address,
        store_id,
      });

      return sendSuccess(res, {
        message: "Signup successful",
        data,
      });
    } catch (err) {
      const message = err?.message || "Signup failed";
      const statusCode = message === "User already exists" ? 409 : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  sendSignupOtp: async (req, res) => {
    try {
      const { email } = req.body || {};
      const data = await AuthService.sendSignupOtp({ email });

      return sendSuccess(res, {
        message: "OTP sent to your email address",
        data,
      });
    } catch (err) {
      const message = err?.message || "Failed to send OTP";
      const statusCode =
        message === "User already exists"
          ? 409
          : message === "Please wait before requesting another OTP"
            ? 429
            : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  verifySignupOtp: async (req, res) => {
    try {
      const { email, otp } = req.body || {};
      const data = await AuthService.verifySignupOtp({ email, otp });

      return sendSuccess(res, {
        message: "Email verified successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "OTP verification failed";
      const statusCode =
        message === "OTP has expired"
          ? 410
          : message.startsWith("Too many attempts")
            ? 429
            : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  login: async (req, res) => {
    try {
      const { email, password } = req.body || {};

      const data = await AuthService.login({
        email,
        password,
      });

      return res.status(200).json({
        success: true,
        code: 200,
        message: "Login successful",
        data,
      });
    } catch (err) {
      const message = err?.message || "Login failed";
      return buildFailureResponse(res, authErrorStatus(message), message);
    }
  },

  changePassword: async (req, res) => {
    try {
      const user_id = req.user?.user_id;
      const { newPassword, confirmnewPassword } = req.body || {};
      const data = await AuthService.changePassword({
        user_id,
        newPassword,
        confirmnewPassword,
      });

      return res.status(200).json({
        success: true,
        code: 200,
        message: "Password changed successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Password change failed";
      if (message === "User not found") {
        return buildFailureResponse(res, 404, message);
      }
      if (message === "Passwords do not match") {
        return buildFailureResponse(res, 401, message);
      }
      return buildFailureResponse(res, 400, message);
    }
  },

  forgotPassword: async (req, res) => {
    try {
      const { email } = req.body || {};
      const data = await AuthService.forgotPassword({ email });
      return res.status(200).json({
        success: true,
        code: 200,
        message: "OTP sent to your email address",
        data,
      });
    } catch (err) {
      const message = err?.message || "Failed to send OTP";
      const statusCode =
        message === "No account found with this email" ? 404 : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  verifyOtp: async (req, res) => {
    try {
      const { email, otp } = req.body || {};
      const data = await AuthService.verifyOtp({ email, otp });
      return res.status(200).json({
        success: true,
        code: 200,
        message: "OTP verified successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "OTP verification failed";
      const statusCode =
        message === "No account found with this email"
          ? 404
          : message === "OTP has expired"
            ? 410
            : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  resetPassword: async (req, res) => {
    try {
      const { resetToken, newPassword, confirmPassword } = req.body || {};
      const data = await AuthService.resetPassword({
        resetToken,
        newPassword,
        confirmPassword,
      });
      return res.status(200).json({
        success: true,
        code: 200,
        message: "Password reset successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Password reset failed";
      const statusCode =
        message === "Invalid or expired reset token" ? 400 : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  loginTwilio: async (req, res) => {
    try {
      const { phone, password } = req.body || {};
      const data = await AuthService.loginTwilio({ phone, password });
      return res.status(200).json({
        success: true,
        code: 200,
        message: "OTP sent to your phone",
        data,
      });
    } catch (err) {
      const message = err?.message || "Failed to send OTP";
      const statusCode = message === "Invalid credentials" ? 401 : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  loginTwilioVerify: async (req, res) => {
    try {
      const { phone, password, otp } = req.body || {};
      const data = await AuthService.loginTwilioVerify({
        phone,
        password,
        otp,
      });
      return res.status(200).json({
        success: true,
        code: 200,
        message: "Login successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Login failed";
      const statusCode =
        message === ACCOUNT_DEACTIVATED_MESSAGE
          ? 403
          : message === "Invalid credentials"
            ? 401
            : message === "OTP has expired"
              ? 410
              : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  loginTwilioOtp: async (req, res) => {
    try {
      const { phone, countryCode } = getPhoneAndCountryCodeFromRequest(req);

      console.log(phone, countryCode);

      if (!phone) {
        return buildFailureResponse(
          res,
          400,
          'phone is required. Send JSON: { "countryCode": "+91", "phone": "9780007922" } with header Content-Type: application/json',
        );
      }

      const data = await AuthService.loginTwilioOtp({ phone, countryCode });

      return sendSuccess(res, {
        message: data.is_new_user
          ? "Account created and OTP sent to your phone"
          : "OTP sent to your phone",
        data,
      });
    } catch (err) {
      const message = err?.message || "Failed to send OTP";
      const statusCode = message === ACCOUNT_DEACTIVATED_MESSAGE ? 403 : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  loginTwilioOtpVerify: async (req, res) => {
    try {
      const { phone, countryCode } = getPhoneAndCountryCodeFromRequest(req);
      const otp = getOtpFromRequest(req);

      if (!phone) {
        return buildFailureResponse(
          res,
          400,
          'phone is required. Send JSON: { "countryCode": "+91", "phone": "9780007922", "otp": "123456" } with Content-Type: application/json',
        );
      }

      const data = await AuthService.loginTwilioOtpVerify({
        phone,
        countryCode,
        otp,
      });

      return sendSuccess(res, {
        message: "Login successfully",
        data,
      });
    } catch (err) {
      const message = err?.message || "Login failed";
      const statusCode =
        message === ACCOUNT_DEACTIVATED_MESSAGE
          ? 403
          : message === "Invalid credentials"
            ? 401
            : message === "OTP has expired"
              ? 410
              : 400;
      return buildFailureResponse(res, statusCode, message);
    }
  },

  logout: (req, res) => {
    try {
      const authHeader = req.headers.authorization || "";
      const [, token] = authHeader.split(" ");

      if (token) {
        addToBlacklist(token);
      }

      return res.status(200).json({
        success: true,
        code: 200,
        message: "Logged out successfully",
        data: null,
      });
    } catch (_err) {
      return res.status(500).json({
        success: false,
        code: 500,
        message: "Logout failed",
        data: null,
      });
    }
  },
};

export default AuthController;
