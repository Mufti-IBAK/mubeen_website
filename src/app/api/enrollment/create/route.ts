import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { Resend } from 'resend';
import { revalidateCatalogPaths } from '@/lib/revalidate';
import {
  isFreeSubscription,
  resolveAuthoritativePlan,
} from '@/lib/subscription-utils';

function escapeHtml(s: string) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getBearer(req: NextRequest) {
  const h = req.headers.get('authorization') || req.headers.get('Authorization');
  if (!h) return null;
  const p = h.split(' ');
  return p.length === 2 && /^bearer$/i.test(p[0]) ? p[1] : null;
}

export async function POST(req: NextRequest) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;

    const body = await req.json().catch(() => ({}));
    const program_id = body?.program_id ? Number(body.program_id) : null;
    const skill_id = body?.skill_id ? Number(body.skill_id) : null;
    const type = body?.type === 'skill' ? 'skill' : 'program';
    const form_data = (body?.form_data ?? {}) as Record<string, unknown>;
    const requested_sub_type = body?.subscription_type ?? null;

    if ((!program_id && !skill_id) || (program_id && Number.isNaN(program_id)) || (skill_id && Number.isNaN(skill_id))) {
       return NextResponse.json({ error: 'Invalid program_id or skill_id' }, { status: 400 });
    }

    const bearer = getBearer(req);
    const cookieStore = await cookies();
    const s = createServerClient(url, anon, { cookies: { getAll: () => cookieStore.getAll(), setAll: () => undefined as any } });

    let user: any = null;
    if (bearer) {
      const tmp = createClient(url, anon);
      const u = await tmp.auth.getUser(bearer);
      user = u.data.user || null;
    } else {
      const u = await s.auth.getUser();
      user = u.data.user || null;
    }

    const admin = createClient(url, service);

    // Attempt to enrich from profiles if available
    let profileFullName: string | null = null;
    let profileEmail: string | null = null;
    if (user?.id) {
      const { data: prof } = await admin.from('profiles').select('full_name,email,phone,whatsapp_number').eq('id', user.id).maybeSingle();
      profileFullName = (prof as any)?.full_name ?? null;
      profileEmail = (prof as any)?.email ?? null;

      // Update profile if phone/whatsapp is provided in form and missing/different in profile
      const formPhone = (form_data as any)?.phone || (form_data as any)?.phoneNumber || null;
      const formWhatsapp = (form_data as any)?.whatsapp || (form_data as any)?.whatsapp_number || null;
      
      const updates: any = {};
      if (formPhone && formPhone !== (prof as any)?.phone) updates.phone = formPhone;
      if (formWhatsapp && formWhatsapp !== (prof as any)?.whatsapp_number) updates.whatsapp_number = formWhatsapp;
      
      if (Object.keys(updates).length > 0) {
        await admin.from('profiles').update(updates).eq('id', user.id);
      }
    }

    const formEmail = (form_data as any)?.email || (form_data as any)?.user_email || null;
    const formName = (form_data as any)?.full_name || (form_data as any)?.user_name || (form_data as any)?.name || null;

    // New simplified model: no categories; capture registration meta inside form_data
    const registration_mode = 'solo';

    const payload: any = {
      user_id: user?.id ?? null,
      user_email: profileEmail || user?.email || formEmail || null,
      user_name: profileFullName || user?.user_metadata?.full_name || formName || null,
      type: type, // 'program' or 'skill'
      program_id: program_id || null,
      skill_id: skill_id || null,
      status: 'pending',
      payment_status: 'unpaid',
      form_data: {
        ...form_data,
        registration_mode,
        participant_count: 1,
      },
    };

    // Unified Pricing Check (pricing_plans — safe for dual recurring + one-time + free plans)
    let isFree = false;
    if ((type === 'program' && program_id) || (type === 'skill' && skill_id)) {
      const eid = (type === 'program' ? program_id : skill_id) as number;
      const requestedPlanId = body?.plan_id ? Number(body.plan_id) : null;
      const plan = await resolveAuthoritativePlan(admin, {
        entityType: type,
        entityId: eid,
        planId: requestedPlanId,
        subscriptionType: requested_sub_type,
      });

      if (plan) {
        if (isFreeSubscription(plan.subscription_type, plan.price)) {
          isFree = true;
          payload.amount = 0;
          payload.currency = plan.currency || 'NGN';
          payload.subscription_type = 'free';
          payload.plan_id = plan.id;
          payload.status = 'active';
          payload.payment_status = 'paid';
          payload.expires_at = null;
        } else if (plan.price > 0) {
          payload.amount = plan.price;
          payload.currency = plan.currency || 'NGN';
          payload.subscription_type = plan.subscription_type || 'monthly';
          payload.plan_id = plan.id;
        }
      }
    }

    // Helper: send non-blocking confirmation email for free registrations
    const sendFreeConfirmationEmail = async (enrollmentId: number) => {
      try {
        if (!process.env.RESEND_API_KEY || !payload.user_email) return;
        const table = type === 'skill' ? 'skills' : 'programs';
        const eid = type === 'skill' ? skill_id : program_id;
        let title = type === 'skill' ? 'Skill-Up Course' : 'Mubeen Academy Program';
        if (eid) {
          const { data: ent } = await admin.from(table).select('title').eq('id', eid).maybeSingle();
          if (ent?.title) title = ent.title;
        }
        const resend = new Resend(process.env.RESEND_API_KEY);
        const from = process.env.EMAIL_FROM || 'Mubeen Academy <onboarding@resend.dev>';
        const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://mubeen-website.vercel.app').replace(/\/$/, '');
        await resend.emails.send({
          from,
          to: [String(payload.user_email).trim().toLowerCase()],
          subject: `Registration Confirmed: ${title} — Mubeen Academy`,
          html: `
            <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; max-width: 560px; margin: 0 auto;">
              <h2 style="color: #059669;">Registration Successful!</h2>
              <p>Assalamu 'alaykum <strong>${escapeHtml(payload.user_name || 'Student')}</strong>,</p>
              <p>Your registration for <strong>${escapeHtml(title)}</strong> (Free Program) is confirmed and your enrollment is now <strong>Active</strong>.</p>
              <div style="background: #f3f4f6; border-radius: 10px; padding: 16px; margin: 16px 0;">
                <p style="margin: 4px 0;"><strong>Program:</strong> ${escapeHtml(title)}</p>
                <p style="margin: 4px 0;"><strong>Fee:</strong> Free</p>
                <p style="margin: 4px 0;"><strong>Enrollment ID:</strong> #${enrollmentId}</p>
              </div>
              <p>For updates, class links, or assistance, please reach out to us:</p>
              <ul>
                <li><strong>Email:</strong> <a href="mailto:mubeenacademy001@gmail.com">mubeenacademy001@gmail.com</a></li>
                <li><strong>WhatsApp:</strong> <a href="https://wa.me/2349037167552">09037167552</a></li>
              </ul>
              <p style="margin: 24px 0;">
                <a href="${site}/dashboard/registrations" style="display: inline-block; background: #0284c7; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 8px;">
                  View My Registrations
                </a>
              </p>
              <p>JazakAllah Khair,<br/>The Mubeen Academy Team</p>
            </div>
          `,
        });
      } catch (err) {
        console.warn('Free registration email failed:', err);
      }
    };

    // For free programs, if the user already has an active enrollment, reuse it idempotently
    if (isFree) {
      let existingActiveId: number | null = null;
      if (payload.user_id) {
        let q = admin.from('enrollments').select('id').eq('status', 'active').eq('user_id', payload.user_id);
        if (program_id) q = q.eq('program_id', program_id);
        if (skill_id) q = q.eq('skill_id', skill_id);
        const { data: ex } = await q.order('created_at', { ascending: false }).maybeSingle();
        existingActiveId = (ex as any)?.id ?? null;
      }
      if (existingActiveId) {
        return NextResponse.json({ ok: true, id: existingActiveId, is_free: true, already_registered: true });
      }
    }

    // Pay-later upsert behavior: reuse existing pending registration for same user and entity
    let existingId: number | null = null;
    if (payload.user_id) {
      let q = admin
        .from('enrollments')
        .select('id')
        .eq('status', 'pending')
        .eq('user_id', payload.user_id);
      
      if (program_id) q = q.eq('program_id', program_id);
      if (skill_id) q = q.eq('skill_id', skill_id);
        
      const { data: ex } = await q.order('created_at', { ascending: false }).maybeSingle();
      existingId = (ex as any)?.id ?? null;
    }
    
    if (!existingId && payload.user_email) {
      let q = admin
        .from('enrollments')
        .select('id')
        .eq('status', 'pending')
        .eq('user_email', payload.user_email);

      if (program_id) q = q.eq('program_id', program_id);
      if (skill_id) q = q.eq('skill_id', skill_id);

      const { data: ex2 } = await q.order('created_at', { ascending: false }).maybeSingle();
      existingId = (ex2 as any)?.id ?? null;
    }

    if (existingId) {
      const updatePayload: Record<string, unknown> = {
        form_data: payload.form_data,
        user_email: payload.user_email,
        user_name: payload.user_name,
      };
      if (typeof payload.amount !== 'undefined') {
        updatePayload.amount = payload.amount;
        updatePayload.currency = payload.currency;
        updatePayload.subscription_type = payload.subscription_type;
      }
      if (payload.plan_id) updatePayload.plan_id = payload.plan_id;
      if (isFree) {
        updatePayload.status = 'active';
        updatePayload.payment_status = 'paid';
        updatePayload.expires_at = null;
        updatePayload.updated_at = new Date().toISOString();
      }
      const { error: updErr } = await admin
        .from('enrollments')
        .update(updatePayload)
        .eq('id', existingId);
      if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });
      if (isFree) {
        await sendFreeConfirmationEmail(existingId);
        revalidateCatalogPaths();
      }
      return NextResponse.json({ ok: true, id: existingId, is_free: isFree });
    }

    const { data, error } = await admin
      .from('enrollments')
      .insert(payload)
      .select('id')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (isFree && data?.id) {
      await sendFreeConfirmationEmail(Number(data.id));
      revalidateCatalogPaths();
    }
    return NextResponse.json({ ok: true, id: data?.id, is_free: isFree });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'server_error' }, { status: 500 });
  }
}
