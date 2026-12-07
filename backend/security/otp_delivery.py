
import os
import re

import httpx


RESEND_API_URL = "https://api.resend.com/emails"
MSG91_API_URL = "https://control.msg91.com/api/v5/otp"


def send_email_otp(destination: str, otp: str) -> bool:
    """Send a locally generated OTP using Resend."""

    api_key = os.getenv("RESEND_API_KEY")
    sender = os.getenv("RESEND_FROM_EMAIL")

    if not api_key or not sender:
        raise RuntimeError(
            "Resend is not configured. Set RESEND_API_KEY "
            "and RESEND_FROM_EMAIL."
        )

    response = httpx.post(
        RESEND_API_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json={
            "from": sender,
            "to": [destination],
            "subject": "Your IntelliQuery verification code",
            "text": (
                f"Your IntelliQuery verification code is {otp}. "
                "It expires in 5 minutes. Do not share this code."
            ),
            "html": (
                "<p>Your IntelliQuery verification code is:</p>"
                f"<h2>{otp}</h2>"
                "<p>This code expires in 5 minutes. "
                "Do not share it with anyone.</p>"
            ),
        },
        timeout=15.0,
    )

    response.raise_for_status()
    result = response.json()

    if not result.get("id"):
        raise RuntimeError("Resend did not confirm email delivery.")

    return True


def send_sms_otp(destination: str, otp: str) -> bool:
    """Send a locally generated OTP using MSG91."""

    auth_key = os.getenv("MSG91_AUTH_KEY")
    template_id = os.getenv("MSG91_OTP_TEMPLATE_ID")

    if not auth_key or not template_id:
        raise RuntimeError(
            "MSG91 is not configured. Set MSG91_AUTH_KEY "
            "and MSG91_OTP_TEMPLATE_ID."
        )

    mobile = re.sub(r"[\s\-+]", "", destination)

    if not mobile.isdigit():
        raise ValueError(
            "Mobile number must include its international country code."
        )

    expiry = int(
        os.getenv("MSG91_OTP_EXPIRY_MINUTES", "5")
    )

    if not 1 <= expiry <= 10080:
        raise ValueError("MSG91 OTP expiry must be between 1 and 10080 minutes.")

    response = httpx.post(
        MSG91_API_URL,
        params={
            "template_id": template_id,
            "mobile": mobile,
            "otp": otp,
            "otp_length": 6,
            "otp_expiry": expiry,
        },
        headers={
            "authkey": auth_key,
            "Content-Type": "application/json",
        },
        json={},
        timeout=15.0,
    )

    response.raise_for_status()
    result = response.json()

    if result.get("type") != "success":
        raise RuntimeError("MSG91 did not confirm OTP submission.")

    return True
