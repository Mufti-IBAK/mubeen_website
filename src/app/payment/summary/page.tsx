import React from 'react';
import { supabase } from '@/lib/supabaseClient';
import { verifySummaryToken } from '@/lib/payment-utils';
import { formatPeriodLabel, pickPreferredPlan } from '@/lib/subscription-utils';
import PaymentCheckoutActions from '@/components/payment/PaymentCheckoutActions';

export default async function PaymentSummary({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const token = sp.token || '';
  const data = verifySummaryToken(token);
  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 text-center text-[hsl(var(--muted-foreground))]">
        Invalid or expired payment summary link. Please return to the payment page and try again.
      </div>
    );
  }
  const full_name = data.full_name || '';
  const email = data.email || '';
  const kind = data.kind as ('program'|'skill'|'donation'|'other');
  const amountToken = String(data.amount || '');
  let amount = amountToken;
  let currency = data.currency || 'NGN';
  const program_id = data.program_id ? Number(data.program_id) : undefined;
  const skill_id = data.skill_id ? Number(data.skill_id) : undefined;
  let plan_id = data.plan_id ? Number(data.plan_id) : undefined;
  let subscription_type = data.subscription_type ? String(data.subscription_type) : undefined;
  const description = data.description || '';
  const enrollment_id = data.enrollment_id || data.se ? String(data.enrollment_id || data.se) : '';

  // For program/skill payments, fetch authoritative price from pricing_plans (multi-plan safe)
  if (program_id || skill_id) {
    const entityType = program_id ? 'program' : 'skill';
    const entityId = (program_id || skill_id)!;
    const { data: planRows } = await supabase
      .from('pricing_plans')
      .select('id, entity_type, entity_id, price, currency, subscription_type, is_active')
      .eq('entity_type', entityType)
      .eq('entity_id', entityId)
      .order('id', { ascending: true });

    const picked = pickPreferredPlan((planRows as any[]) || [], {
      planId: plan_id,
      subscriptionType: subscription_type,
    });

    if (picked && Number(picked.price) > 0) {
      amount = String(Number(picked.price));
      currency = picked.currency || currency;
      plan_id = picked.id;
      subscription_type = picked.subscription_type;
    } else if (program_id) {
      const { data: plan } = await supabase
        .from('program_plans')
        .select('price,currency')
        .eq('program_id', program_id)
        .eq('plan_type', 'individual')
        .is('family_size', null)
        .limit(1)
        .maybeSingle();
      if (plan) {
        amount = String(Number((plan as any).price || 0));
        currency = (plan as any).currency || currency;
      }
    }
  }

  // Load program card for UX
  let program: any = null;
  if (program_id) {
    const { data } = await supabase
      .from('programs')
      .select('title,image_url,duration,start_date,schedule,faqs,tags')
      .eq('id', program_id)
      .maybeSingle();
    program = (data as any) || null;
  }

  return (
    <div className="min-h-screen bg-[hsl(var(--background))] px-6 py-24">
      <div className="container-page max-w-2xl space-y-6">
        <h1 className="text-3xl font-extrabold">Review Payment</h1>
        {program && (
          <div className="rounded-xl border border-[hsl(var(--border))] overflow-hidden">
            {program.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={program.image_url as string} alt={program.title || 'Program'} className="w-full h-40 object-cover" />
            ) : null}
            <div className="p-4 space-y-2">
              <h2 className="text-lg font-semibold">{program.title || 'Program'}</h2>
              {program.duration && <p className="text-sm text-[hsl(var(--muted-foreground))]">Duration: {program.duration}</p>}
              {program.start_date && <p className="text-sm text-[hsl(var(--muted-foreground))]">Start: {program.start_date}</p>}
              {((program.tags && Array.isArray(program.tags)) ? program.tags.length>0 : false) && (
                <div className="flex flex-wrap gap-2">
                  {program.tags.map((t: string) => (<span key={t} className="badge">{t}</span>))}
                </div>
              )}
              {program.schedule && (
                <div className="prose prose-sm">
                  <h3>Schedule</h3>
                  <ul>
                    {((Array.isArray(program.schedule?.items) ? program.schedule.items : program.schedule) as any[]).map((s: any, idx: number) => (
                      <li key={idx}>{s.when || s.date}: {s.title || s.name}</li>
                    ))}
                  </ul>
                </div>
              )}
              {program.faqs && Array.isArray(program.faqs) && program.faqs.length > 0 && (
                <div className="prose prose-sm">
                  <h3>FAQ</h3>
                  <ul>
                    {program.faqs.map((f: any, idx: number) => (<li key={idx}><span className="font-medium">{f.q || f.question}</span>: {f.a || f.answer}</li>))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
        <div className="card">
          <div className="card-body space-y-2">
            <p><span className="font-medium">Name:</span> {full_name}</p>
            <p><span className="font-medium">Email:</span> {email}</p>
            <p><span className="font-medium">Type:</span> {kind}</p>
            {subscription_type ? (
              <p><span className="font-medium">Payment Plan:</span> {formatPeriodLabel(subscription_type)}</p>
            ) : null}
            {program_id ? <p><span className="font-medium">Program ID:</span> {program_id}</p> : null}
            {kind === 'other' && description ? <p><span className="font-medium">Description:</span> {description}</p> : null}
            <p><span className="font-medium">Amount:</span> {currency} {Number(amount || '0').toLocaleString()}</p>
          </div>
        </div>

        <div className="rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4 text-sm text-[hsl(var(--muted-foreground))] space-y-1.5">
          <h2 className="font-semibold text-[hsl(var(--foreground))]">How to Complete Your Payment</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Bank Transfer (Recommended):</strong> Generates a one-time account number right here on this page—safe to switch to your bank app even if Chrome reloads.</li>
            <li><strong>Card / USSD:</strong> Redirects you securely to Flutterwave Checkout.</li>
          </ul>
        </div>

        <PaymentCheckoutActions
          full_name={full_name}
          email={email}
          kind={kind}
          program_id={program_id}
          skill_id={skill_id}
          plan_id={plan_id}
          subscription_type={subscription_type}
          description={description}
          amount={amount}
          currency={currency}
          enrollment_id={enrollment_id}
        />
      </div>
    </div>
  );
}