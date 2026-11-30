import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { Resend } from "https://esm.sh/resend@2.0.0";
import { verifySharedSecret, errorResponse } from "../_shared/cors.ts";
import { resolveLang, withLang } from "../_shared/language.ts";
import {
  renderEmail,
  bodyRow,
  ctaRow,
  h1,
  paragraph,
  fineprint,
  callout,
} from "../_shared/email-chrome.ts";

// n8n-called function — no browser CORS needed
const serverHeaders = { 'Content-Type': 'application/json' };

serve(async (req) => {
  // No CORS preflight needed — this is server-to-server only
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  // Verify shared secret from n8n
  const authError = verifySharedSecret(req);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const reportId = body.report_id as string | undefined;

    if (!reportId) {
      return errorResponse('report_id is required', 400, serverHeaders);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('NEW_N8N_SERVICE_ROLE_KEY') ?? ''
    );

    // Look up the report + owner language BEFORE flipping the status. The
    // status flip is the "your report is ready" signal, so for non-English
    // users translation must complete first — otherwise their first look at
    // the report is the English fallback (the readiness gate of the language
    // contract, docs/LANGUAGE_CONTRACT_PLAN.md).
    const { data: report, error: reportError } = await supabase
      .from('reports')
      .select('id, user_id, title, payload')
      .eq('id', reportId)
      .single();

    if (reportError || !report) {
      console.error('Failed to fetch report:', reportError);
      return errorResponse('Failed to fetch report', 500, serverHeaders);
    }

    // Fetch user email + language
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('email, first_name, preferred_language')
      .eq('id', report.user_id)
      .single();

    if (profileError || !profile?.email) {
      console.error('Failed to fetch profile/email:', profileError);
      return errorResponse('Failed to fetch recipient email', 500, serverHeaders);
    }

    const targetLang = resolveLang(profile.preferred_language);
    if (targetLang !== 'en') {
      // Translate every section into the user's language before the report is
      // announced. Failure NEVER blocks the report: a failed or timed-out
      // translation falls back to English display (readable, alerted on) —
      // blocking would mean the user gets nothing at all.
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 150_000);
        const resp = await fetch(
          `${Deno.env.get('SUPABASE_URL')}/functions/v1/translate-section`,
          {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'x-shared-secret': Deno.env.get('N8N_SHARED_SECRET') ?? '',
            },
            body: JSON.stringify({ report_id: reportId, target_language: targetLang }),
          },
        );
        clearTimeout(timer);
        const result = await resp.json().catch(() => ({}));
        console.log(
          `[analysis-completed] translate-section for ${reportId} (${targetLang}):`,
          JSON.stringify(result),
        );
      } catch (e) {
        console.error('[analysis-completed] translation failed, proceeding with English fallback:', e);
      }
    }

    // Update report status to pending_review (ready for user chat)
    const { error: updateError } = await supabase
      .from('reports')
      .update({ status: 'pending_review' })
      .eq('id', reportId);

    if (updateError) {
      console.error('Failed to update report status:', updateError);
      return errorResponse('Failed to update report status', 500, serverHeaders);
    }

    // Admin rerun of an existing report (e.g. regenerating a tester's report
    // after a prompt fix): an operator sets reports.payload.suppress_ready_email
    // = true before the rerun so the user is not emailed about it. The flag is
    // left in place (both the WF4P call and the status trigger reach this
    // function) and cleared by hand once the rerun is done.
    const suppressEmail =
      (report as { payload?: { suppress_ready_email?: unknown } }).payload?.suppress_ready_email === true;
    if (suppressEmail) {
      console.log(`[analysis-completed] ready email suppressed for ${reportId} (admin rerun)`);
      return new Response(JSON.stringify({ success: true, email_skipped: true, reason: 'suppressed' }), {
        headers: serverHeaders,
      });
    }

    // Send report-ready email via Resend
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    if (!resendApiKey) {
      console.warn('RESEND_API_KEY not set; skipping email');
      return new Response(JSON.stringify({ success: true, email_skipped: true }), {
        headers: serverHeaders,
      });
    }

    const resend = new Resend(resendApiKey);
    const firstName = profile.first_name || 'there';
    const lang: 'en' | 'nl' =
      (profile as { preferred_language?: string }).preferred_language === 'nl' ? 'nl' : 'en';
    // Carry the email's language in the link so /chat (and the login page a
    // fresh device lands on first) opens in that language before login.
    const chatUrl = withLang('https://cairnly.io/chat', lang);

    // English is the source. Dutch follows the glossary tone (casual je-form,
    // no em-dashes, brand terms in English). See LOCALIZATION_PLAYBOOK.md.
    const COPY = {
      en: {
        subject: 'Your Cairnly analysis is ready',
        preheader: 'Your assessment has been analyzed and is ready to walk through.',
        h1: `Your personality & career analysis is ready, ${firstName}`,
        p1: `We've analyzed your survey and mapped out your personality profile, natural strengths, best-fit careers, and dream job fit. Your AI career coach is ready to walk you through every section.`,
        calloutTitle: 'Typically takes 20-30 minutes',
        calloutBody: 'Your session is saved if you need to pause and come back.',
        cta: 'Start Your Coaching Session',
        fineprint: 'If you did not request this, you can ignore this email.',
      },
      nl: {
        subject: 'Je Cairnly analyse is klaar',
        preheader: 'Je assessment is geanalyseerd en klaar om door te nemen.',
        h1: `Je persoonlijkheids- & loopbaananalyse is klaar, ${firstName}`,
        p1: `We hebben je enquête geanalyseerd en een volledig beeld opgebouwd van je persoonlijkheid, sterke punten, passende carrières en droombaan. Je AI-loopbaancoach staat klaar om je er doorheen te leiden.`,
        calloutTitle: 'Duurt meestal 20-30 minuten',
        calloutBody: 'Je sessie wordt opgeslagen als je even wilt pauzeren en later verder wilt.',
        cta: 'Start je coachingsessie',
        fineprint: 'Heb je dit niet aangevraagd? Dan kun je deze e-mail negeren.',
      },
    } as const;
    // Encore (older readers): own wording, Dutch in formal "u". reports.survey_id
    // is often NULL, so the owner's most recent access code names the product
    // (same check as translate-section).
    const { data: lastCode } = await supabase
      .from('access_codes')
      .select('survey_type')
      .eq('user_id', report.user_id)
      .order('used_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    const isEncore = /^encore/i.test(String(lastCode?.survey_type ?? ''));
    const ENCORE_COPY = {
      en: {
        subject: 'Your Cairnly Encore report is ready',
        preheader: 'Your answers have been read and your directions are ready.',
        h1: `Your Encore report is ready, ${firstName}`,
        p1: `We have read your answers and worked out a profile of who you are now, plus directions that fit this stage of your life. Your coach is ready to go through them with you, one part at a time.`,
        calloutTitle: 'Takes about 20 to 30 minutes',
        calloutBody: 'Everything is saved, so you can stop and come back whenever you like.',
        cta: 'Open your report',
        fineprint: COPY.en.fineprint,
      },
      nl: {
        subject: 'Uw Cairnly Encore-rapport is klaar',
        preheader: 'Uw antwoorden zijn verwerkt en uw richtingen staan klaar.',
        h1: `Uw Encore-rapport is klaar, ${firstName}`,
        p1: `We hebben uw antwoorden gelezen en een beeld gemaakt van wie u nu bent, met richtingen die passen bij deze fase van uw leven. Uw coach loopt ze graag stap voor stap met u door.`,
        calloutTitle: 'Duurt ongeveer 20 tot 30 minuten',
        calloutBody: 'Alles wordt bewaard, dus u kunt op elk moment stoppen en later verdergaan.',
        cta: 'Open uw rapport',
        fineprint: 'Heeft u dit niet aangevraagd? Dan kunt u deze e-mail negeren.',
      },
    } as const;
    const c = isEncore ? ENCORE_COPY[lang] : COPY[lang];
    const subject = c.subject;

    const bodyHtml =
      bodyRow(
        h1(c.h1) +
        paragraph(c.p1) +
        callout(c.calloutTitle, `
          <p style="margin:0;color:#3D4A53;font-size:14.5px;line-height:1.65;font-family:'Inter',Arial,sans-serif;font-weight:500;">
            ${c.calloutBody}
          </p>
        `)
      ) +
      ctaRow(c.cta, chatUrl) +
      `<tr><td style="padding:0 48px 24px;background-color:#ECE4D2;" class="px-mob">${fineprint(c.fineprint)}</td></tr>`;

    const html = renderEmail({
      title: subject,
      preheader: c.preheader,
      bodyHtml,
    });

    const { error: emailError } = await resend.emails.send({
      from: 'Cairnly <no-reply@cairnly.io>',
      to: [profile.email],
      subject,
      html,
    });

    if (emailError) {
      console.error('Failed to send report-ready email:', emailError);
      return errorResponse('Failed to send email', 500, serverHeaders);
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: serverHeaders,
    });
  } catch (error) {
    console.error('Error in analysis-completed function:', error);
    return errorResponse('Internal server error', 500, serverHeaders);
  }
});
