import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { getAuthenticatedUser, requireAdmin, escapeHtml } from "@/lib/admin-auth";

const resend = new Resend(process.env.RESEND_API_KEY);
const EMAIL_FROM =
  process.env.EMAIL_FROM || "Mubeen Academy <no-reply@example.com>";

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const { name, email, program, category, enrollmentType } = body;

    if (!name || !email || !program) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // Prevent abuse as an open email relay: non-admins may only send confirmations to their own verified email
    const targetEmail = String(email).trim().toLowerCase();
    const userEmail = (user.email || "").trim().toLowerCase();
    if (targetEmail !== userEmail) {
      const admin = await requireAdmin(req);
      if (!admin) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (!process.env.RESEND_API_KEY) {
      console.warn("RESEND_API_KEY not configured; skipping email send");
      return NextResponse.json({ ok: true, skipped: true });
    }

    const safeName = escapeHtml(name);
    const safeProgram = escapeHtml(program);
    const safeCategory = category ? escapeHtml(category) : "";
    const safeEnrollmentType = enrollmentType ? escapeHtml(enrollmentType) : "";

    const { data, error } = await resend.emails.send({
      from: EMAIL_FROM,
      to: [targetEmail],
      subject: "Your Registration for Mubeen Academy is Confirmed!",
      html: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6;">
          <h2 style="color: #4299e1;">Assalamu 'alaykum ${safeName},</h2>
          <p>Thank you for registering for the <strong>${safeProgram}</strong> at Mubeen Academy!</p>
          <p>We have received your application and are excited to have you join our community of learners. Here are the details of your registration:</p>
          <ul>
            <li><strong>Name:</strong> ${safeName}</li>
            <li><strong>Program:</strong> ${safeProgram}</li>
            ${safeCategory ? `<li><strong>Category:</strong> ${safeCategory}</li>` : ""}
            ${safeEnrollmentType ? `<li><strong>Enrollment Type:</strong> ${safeEnrollmentType}</li>` : ""}
          </ul>
          <p>Please proceed with the payment to secure your spot. A member of our team will be in touch with you within <strong>24 hours</strong> to confirm the next steps.</p>
          <p>If you have any questions, please do not hesitate to contact our support team by replying to this email or sending a message to <a href="mailto:mubeenacademy001@gmail.com">mubeenacademy001@gmail.com</a>.</p>
          <p>JazakAllah Khair,<br/>The Mubeen Academy Team</p>
        </div>
      `,
    });

    if (error) {
      console.error("Resend error:", error);
      return NextResponse.json({ error: "Error sending email" }, { status: 200 });
    }

    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("API Error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 200 }
    );
  }
}
