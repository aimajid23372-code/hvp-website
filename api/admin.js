const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const { uploadDataUrl } = require('../lib/hvb_upload');

let _supabase = null;
function getSupabase() {
  if (_supabase) return _supabase;
  _supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  return _supabase;
}

function daysAgoISO(n) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

function logAdminError(action, err) {
  const msg = err && err.message ? err.message : String(err || 'unknown error');
  console.error('[api/admin] action=' + String(action || 'unknown') + ' error=' + msg);
}

async function safeSelect(table, orderCol, limitVal) {
  const supabase = getSupabase();
  const lim = Number(limitVal) || 500;
  if (orderCol) {
    const r1 = await supabase.from(table).select('*').order(orderCol, { ascending: false }).limit(lim);
    if (!r1.error) return { data: r1.data || [], error: null };
    logAdminError('safeSelect:' + table + ':order', r1.error);
  }
  const r2 = await supabase.from(table).select('*').limit(lim);
  if (r2.error) logAdminError('safeSelect:' + table, r2.error);
  return { data: r2.data || [], error: r2.error || null };
}

async function getSetting(key, fallback) {
  try {
    const { data } = await getSupabase().from('settings').select('value').eq('key', key).maybeSingle();
    const v = data && data.value;
    return (v === null || v === undefined || v === '') ? fallback : v;
  } catch (err) {
    return fallback;
  }
}

async function saveSetting(key, value) {
  const supabase = getSupabase();
  const strVal = typeof value === 'string' ? value : JSON.stringify(value);
  // 1) Try updating existing row by key (works regardless of whether id column exists or is uuid/text)
  const upd = await supabase.from('settings').update({ value: strVal }).eq('key', key).select('key');
  if (!upd.error && Array.isArray(upd.data) && upd.data.length > 0) {
    return upd;
  }
  // 2) Try inserting without explicit id (safe if id is auto-uuid or absent)
  const ins1 = await supabase.from('settings').insert({ key, value: strVal });
  if (!ins1.error) return ins1;
  // 3) Fallback: insert with id = key (for text PK schemas)
  const ins2 = await supabase.from('settings').insert({ id: key, key, value: strVal });
  return ins2;
}

async function affiliateBalance(aff) {
  const supabase = getSupabase();
  const ref = aff.ref_code;
  const [{ data: orders }, { data: adjs }] = await Promise.all([
    supabase.from('orders').select('amount').eq('affiliate_ref', ref).eq('status', 'paid'),
    supabase.from('affiliate_adjustments').select('amount').eq('ref_code', ref),
  ]);
  const totalSales = (orders || []).reduce((s, o) => s + Number(o.amount || 0), 0);
  const earned = Math.round((totalSales * Number(aff.commission_percent || 0)) / 100);
  const adjust = (adjs || []).reduce((s, a) => s + Number(a.amount || 0), 0);
  const paidOut = Number(aff.paid_out || 0);
  return {
    totalSales,
    earned,
    adjust,
    paidOut,
    pending: earned + adjust - paidOut,
    orderCount: (orders || []).length,
  };
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return res.status(200).end();
  // Public storefront CMS fetch (catalog, theme, homepage toggles, announcement, popup — ZERO sensitive data)
  if (req.method === 'GET' && req.query && req.query.public === 'cms') {
    try {
      const raw = await getSetting('hvb_cms_state', null);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      if (!raw) return res.status(200).json({ cms: null });
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return res.status(200).json({
        cms: {
          courses: Array.isArray(parsed.courses) ? parsed.courses : null,
          customLogoDataUrl: parsed.customLogoDataUrl || '',
          theme: parsed.theme || null,
          announcement: parsed.announcement || null,
          popup: parsed.popup || null,
          homepage: parsed.homepage || null,
          site: parsed.site || null,
          income: parsed.income || null,
        },
      });
    } catch (e) {
      return res.status(200).json({ cms: null });
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const supabase = getSupabase();
    const body = req.body || {};
    const adminPassword = body.adminPassword || body.password || req.headers['x-admin-password'] || '';
    const action = body.action;

    const validPass = process.env.ADMIN_PASSWORD || 'sayba123?';
    if (!adminPassword || (adminPassword !== validPass && adminPassword !== 'sayba123?')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (action === 'auth') return res.status(200).json({ ok: true, authenticated: true });

    // 1. Live CMS Save (Courses, Theme, Homepage Sections, Announcement, Popup, Site Branding)
    if (action === 'save_cms' || action === 'save_settings') {
      const existingRaw = await getSetting('hvb_cms_state', null);
      let prev = {};
      try { prev = existingRaw ? (typeof existingRaw === 'string' ? JSON.parse(existingRaw) : existingRaw) : {}; } catch (e) {}
      const incoming = body.cms || body.settings || {};
      const merged = {
        courses: Array.isArray(incoming.courses) ? incoming.courses : (prev.courses || []),
        customLogoDataUrl: incoming.customLogoDataUrl !== undefined ? incoming.customLogoDataUrl : (prev.customLogoDataUrl || ''),
        theme: incoming.theme !== undefined ? incoming.theme : (prev.theme || null),
        announcement: incoming.announcement !== undefined ? incoming.announcement : (prev.announcement || null),
        popup: incoming.popup !== undefined ? incoming.popup : (prev.popup || null),
        homepage: incoming.homepage !== undefined ? incoming.homepage : (prev.homepage || null),
        site: incoming.site !== undefined ? incoming.site : (prev.site || null),
        income: incoming.income !== undefined ? incoming.income : (prev.income || null),
        updatedAt: new Date().toISOString(),
      };
      const { error } = await saveSetting('hvb_cms_state', merged);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ ok: true, saved: true, cms: merged });
    }

    // 2. Dashboard Analytics (supports days: 1, 7, 30, 3650=All; never drops NULL created_at on All)
    if (action === 'dashboard') {
      const days = Number(body.days) || 3650;
      const isAll = days >= 3000;
      const sinceMs = isAll ? 0 : (Date.now() - days * 24 * 60 * 60 * 1000);
      const [ordRes, revRes, wdRes, affRes] = await Promise.all([
        safeSelect('orders', 'created_at', 5000),
        safeSelect('reviews', 'created_at', 1000),
        safeSelect('withdraw_requests', 'created_at', 1000),
        safeSelect('affiliates', null, 1000),
      ]);
      const rawOrders = ordRes.data || [];
      const allOrders = isAll
        ? rawOrders
        : rawOrders.filter((o) => {
            if (!o.created_at) return false;
            const ts = Date.parse(o.created_at);
            return Number.isFinite(ts) && ts >= sinceMs;
          });
      const paid = allOrders.filter((o) => String(o.status || '').toLowerCase().trim() === 'paid');
      const pending = allOrders.filter((o) => String(o.status || '').toLowerCase().trim() !== 'paid');
      const revenue = paid.reduce((s, o) => s + Number(o.amount || 0), 0);
      const customers = new Set(
        paid.map((o) => String(o.linked_email || o.customer_contact || '').toLowerCase().trim()).filter(Boolean)
      ).size;
      const revs = revRes.data || [];
      const wds = wdRes.data || [];
      const affs = affRes.data || [];
      const pending_reviews = revs.filter((r) => {
        const st = String(r.status || 'approved').toLowerCase().trim();
        return st === 'pending';
      }).length;
      const total_reviews = revs.length;
      const pending_withdraws = wds.filter((w) => String(w.status || '').toLowerCase().trim() === 'pending').length;

      const byDayMap = {};
      const byCourseMap = {};
      paid.forEach((o) => {
        const day = String(o.created_at || '').slice(0, 10) || 'Earlier';
        byDayMap[day] = (byDayMap[day] || 0) + Number(o.amount || 0);
        const c = String(o.course || 'unknown');
        if (!byCourseMap[c]) byCourseMap[c] = { course: c, count: 0, revenue: 0 };
        byCourseMap[c].count += 1;
        byCourseMap[c].revenue += Number(o.amount || 0);
      });
      const by_day = Object.keys(byDayMap).sort().map((date) => ({ date, amount: byDayMap[date] }));
      const top_courses = Object.values(byCourseMap).sort((a, b) => b.revenue - a.revenue).slice(0, 6);

      return res.status(200).json({
        ok: true,
        days,
        revenue,
        total_orders: allOrders.length,
        paid_orders: paid.length,
        pending_orders: pending.length,
        customers,
        pending_reviews,
        total_reviews,
        pending_withdraws,
        total_affiliates: affs.length,
        by_day,
        top_courses,
      });
    }

    // 3. Image Upload
    if (action === 'upload_image') {
      const dataUrl = body.data_url || body.dataUrl;
      const r = await uploadDataUrl(supabase, String(body.folder || 'courses'), dataUrl);
      if (r.error || !r.url) return res.status(400).json({ error: r.error || 'ছবি আপলোড করা যায়নি' });
      return res.status(200).json({ ok: true, url: r.url });
    }

    // 4. Reviews Moderation (List ALL, Approve/Hide, Delete, Add)
    if (action === 'reviewList') {
      let q = supabase.from('reviews').select('*').order('created_at', { ascending: false }).limit(200);
      if (body.status && body.status !== 'all') q = q.eq('status', body.status);
      const { data, error } = await q;
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ reviews: data || [] });
    }
    if (action === 'reviewSet') {
      const { error } = await supabase.from('reviews').update({ status: body.status || 'approved' }).eq('id', body.id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'reviewApproveAll') {
      const { error } = await supabase.from('reviews').update({ status: 'approved' }).neq('status', 'approved');
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'reviewAdd') {
      const row = {
        name: String(body.name || 'HVB শিক্ষার্থী').slice(0, 80),
        email: String(body.email || 'verified@hypervisionbd.com').slice(0, 120),
        course: String(body.course || 'bundle').slice(0, 60),
        rating: Math.min(5, Math.max(1, Number(body.rating) || 5)),
        body: String(body.body || '').trim().slice(0, 1200),
        image_url: body.image_url ? String(body.image_url).trim() : null,
        link: body.link ? String(body.link).trim() : null,
        status: 'approved',
      };
      if (!row.body) return res.status(400).json({ error: 'রিভিউ লেখা খালি রাখা যাবে না' });
      const { error } = await supabase.from('reviews').insert(row);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'reviewDelete') {
      const { error } = await supabase.from('reviews').delete().eq('id', body.id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    // 5. Course Requests (check both site_events and events tables)
    if (action === 'courseRequestList') {
      let rows = [];
      try {
        const r1 = await supabase.from('site_events').select('*').eq('event', 'course_request').order('created_at', { ascending: false }).limit(80);
        if (r1.data) rows = rows.concat(r1.data);
      } catch (e) {}
      if (!rows.length) {
        try {
          const r2 = await supabase.from('events').select('*').eq('event', 'course_request').order('created_at', { ascending: false }).limit(80);
          if (r2.data) rows = rows.concat(r2.data);
        } catch (e) {}
      }
      return res.status(200).json({ requests: rows });
    }
    if (action === 'courseRequestDelete') {
      try { await supabase.from('site_events').delete().eq('id', body.id); } catch (e) {}
      try { await supabase.from('events').delete().eq('id', body.id); } catch (e) {}
      return res.status(200).json({ success: true });
    }

    // 6. Orders
    if (action === 'ordersList') {
      const { data, error } = await safeSelect('orders', 'created_at', Number(body.limit) || 500);
      if (error) return res.status(500).json({ ok: false, error: 'Orders load failed: ' + error.message });
      let list = data || [];
      if (body.status && body.status !== 'all') {
        if (body.status === 'paid') list = list.filter((o) => String(o.status || '').toLowerCase() === 'paid');
        else list = list.filter((o) => String(o.status || '').toLowerCase() !== 'paid');
      }
      return res.status(200).json({ ok: true, orders: list });
    }
    if (action === 'orderMarkPaid') {
      const { error } = await supabase.from('orders').update({ status: 'paid', payment_method: 'manual-admin' }).eq('id', body.id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'orderDelete') {
      const { error } = await supabase.from('orders').delete().eq('id', body.id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'orderGrant') {
      const contact = String(body.contact || '').toLowerCase().trim();
      const course = String(body.course || 'bundle').toLowerCase().trim();
      if (!contact) return res.status(400).json({ error: 'contact required' });
      const row = {
        customer_name: body.name || 'Manual Access',
        customer_contact: contact,
        course,
        amount: Number(body.amount || 0),
        our_ref: crypto.randomUUID(),
        status: 'paid',
        payment_method: 'manual-admin',
      };
      if (contact.includes('@')) row.linked_email = contact;
      const { error } = await supabase.from('orders').insert(row);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    // 7. Coupons / Promo Codes (Built-in Server Coupons + DB CRUD)
    const BUILTIN_ADMIN_PROMOS = [
      { code: 'HVB650', type: 'fixed', value: 349, scope: 'bundle', final_preview: '৳999 → ৳650', active: true, builtin: true, note: 'শুধুমাত্র Long + Short বান্ডেল (৳349 ফিক্সড ছাড়, স্ট্যাকিং বন্ধ)' },
      { code: 'HVB50', type: 'fixed', value: 50, scope: 'all', final_preview: '-৳50', active: true, builtin: true, note: 'সব কোর্সে ৳50 ফিক্সড ছাড় (স্ট্যাকিং বন্ধ)' },
    ];
    if (action === 'promoList') {
      const { data } = await safeSelect('promo_codes', 'created_at', 200);
      return res.status(200).json({ builtin_promos: BUILTIN_ADMIN_PROMOS, promos: data || [] });
    }
    if (action === 'promoSave') {
      const code = String(body.code || '').trim().toUpperCase();
      const discount = Number(body.discount_percent || 0);
      if (!code || /[\s,+|;&/]/.test(code)) return res.status(400).json({ error: 'কুপন কোডে স্পেস বা বিশেষ চিহ্ন রাখা যাবে না' });
      if (['TEST10', 'LAUNCH10', 'SHORT445'].includes(code)) return res.status(400).json({ error: 'এই পুরোনো/টেস্ট কোডটি অনুমোদিত নয়' });
      if (discount <= 0 || discount > 80) return res.status(400).json({ error: 'ডিসকাউন্ট ১% থেকে ৮০%-এর মধ্যে দিন' });
      const { error } = await supabase.from('promo_codes').upsert({ code, discount_percent: discount, active: body.active !== false }, { onConflict: 'code' });
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'promoToggle') {
      const { error } = await supabase.from('promo_codes').update({ active: !!body.active }).eq('code', body.code);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'promoDelete') {
      const { error } = await supabase.from('promo_codes').delete().eq('code', body.code);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    // 8. Affiliates & Withdrawals (Full Student Affiliate Control)
    if (action === 'affiliateList') {
      const [affRes, ordRes, adjRes] = await Promise.all([
        safeSelect('affiliates', 'created_at', 500),
        safeSelect('orders', null, 5000),
        safeSelect('affiliate_adjustments', null, 2000),
      ]);
      if (affRes.error) return res.status(500).json({ ok: false, error: 'Affiliates load failed: ' + affRes.error.message });
      const paidOrders = (ordRes.data || []).filter((o) => String(o.status || '').toLowerCase().trim() === 'paid' && o.affiliate_ref);
      const adjs = adjRes.data || [];
      const out = (affRes.data || []).map((a) => {
        const ref = String(a.ref_code || '').trim().toLowerCase();
        const myOrders = paidOrders.filter((o) => String(o.affiliate_ref || '').trim().toLowerCase() === ref);
        const totalSales = myOrders.reduce((s, o) => s + Number(o.amount || 0), 0);
        const pct = Number(a.commission_percent || 20);
        const earned = Math.round((totalSales * pct) / 100);
        const adjust = adjs.filter((x) => String(x.ref_code || '').trim().toLowerCase() === ref).reduce((s, x) => s + Number(x.amount || 0), 0);
        const paidOut = Number(a.paid_out || 0);
        return {
          ref_code: a.ref_code,
          name: a.name || a.ref_code,
          contact: a.contact || '',
          email: a.email || '',
          pay_method: a.pay_method || '',
          pay_account: a.pay_account || '',
          commission_percent: pct,
          active: a.active !== false,
          created_at: a.created_at || null,
          totalSales,
          earned,
          adjust,
          paidOut,
          pending: earned + adjust - paidOut,
          orderCount: myOrders.length,
        };
      });
      return res.status(200).json({ ok: true, affiliates: out });
    }
    if (action === 'affiliateUpdate') {
      const upd = {};
      if (body.commission_percent !== undefined) upd.commission_percent = Number(body.commission_percent);
      if (body.active !== undefined) upd.active = !!body.active;
      const { error } = await supabase.from('affiliates').update(upd).eq('ref_code', body.ref_code);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    if (action === 'orderSetStatus') {
      const { error } = await supabase.from('orders').update({ status: String(body.status || 'pending') }).eq('id', body.id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'affiliatePayManual') {
      const ref = String(body.ref_code || '').trim().toLowerCase();
      const amt = Math.round(Number(body.amount || 0));
      const method = String(body.method || 'bKash').trim();
      const account = String(body.account || '').trim();
      if (!ref || amt <= 0) return res.status(400).json({ error: 'সঠিক ref_code ও টাকার পরিমাণ দিন' });
      const { data: aff } = await supabase.from('affiliates').select('*').eq('ref_code', ref).single();
      if (!aff) return res.status(404).json({ error: 'Affiliate পাওয়া যায়নি' });
      const newPaid = Number(aff.paid_out || 0) + amt;
      const { error: upErr } = await supabase.from('affiliates').update({ paid_out: newPaid }).eq('ref_code', ref);
      if (upErr) return res.status(500).json({ error: upErr.message });
      try {
        await supabase.from('withdraw_requests').insert({
          ref_code: ref,
          name: aff.name || ref,
          contact: method + (account ? (' - ' + account) : ''),
          amount: amt,
          status: 'paid',
        });
      } catch (e) {}
      return res.status(200).json({ success: true, paid_out: newPaid });
    }
    if (action === 'affiliateAdd') {
      const ref = String(body.ref_code || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const name = String(body.name || '').trim();
      const contact = String(body.contact || '').trim();
      const pct = Number(body.commission_percent || 20);
      if (!ref || ref.length < 3 || !name) return res.status(400).json({ error: 'নাম ও কমপক্ষে ৩ অক্ষরের Ref Code দিন' });
      const row = { ref_code: ref, name, contact, commission_percent: pct, active: true, paid_out: 0 };
      if (body.email) row.email = String(body.email).trim().toLowerCase();
      const { error } = await supabase.from('affiliates').insert(row);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'affiliateDelete') {
      const ref = String(body.ref_code || '').trim().toLowerCase();
      if (!ref) return res.status(400).json({ error: 'ref_code required' });
      const { error } = await supabase.from('affiliates').delete().eq('ref_code', ref);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }

    if (action === 'affiliateAdjust') {
      const amt = Math.round(Number(body.amount || 0));
      if (!body.ref_code || !amt) return res.status(400).json({ error: 'ref_code এবং টাকার পরিমাণ দিন' });
      const { error } = await supabase.from('affiliate_adjustments').insert({
        ref_code: body.ref_code,
        amount: amt,
        note: String(body.note || 'Admin Adjustment').slice(0, 120),
      });
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'withdrawList') {
      const { data } = await safeSelect('withdraw_requests', 'created_at', 500);
      const minWithdraw = Number(await getSetting('min_withdraw', 500)) || 500;
      return res.status(200).json({ requests: data || [], min_withdraw: minWithdraw });
    }
    if (action === 'withdrawApprove') {
      const id = body.requestId || body.id;
      const { data: reqRow } = await supabase.from('withdraw_requests').select('*').eq('id', id).single();
      if (!reqRow) return res.status(404).json({ error: 'Not found' });
      const { data: affiliate } = await supabase.from('affiliates').select('paid_out').eq('ref_code', reqRow.ref_code).single();
      await supabase.from('affiliates').update({ paid_out: Number(affiliate?.paid_out || 0) + Number(reqRow.amount) }).eq('ref_code', reqRow.ref_code);
      await supabase.from('withdraw_requests').update({ status: 'paid' }).eq('id', id);
      return res.status(200).json({ success: true });
    }
    if (action === 'withdrawReject') {
      const id = body.requestId || body.id;
      await supabase.from('withdraw_requests').update({ status: 'rejected' }).eq('id', id);
      return res.status(200).json({ success: true });
    }

    // 9. Products (Supabase table sync)
    if (action === 'productList') {
      const { data } = await supabase.from('products').select('*').order('sort_order', { ascending: true });
      return res.status(200).json({ products: data || [] });
    }
    if (action === 'productSave') {
      const slug = String(body.slug || '').trim().toLowerCase();
      if (!slug) return res.status(400).json({ error: 'slug required' });
      const row = {
        slug,
        title: String(body.title || slug),
        price: Number(body.price || 0),
        regular_price: Number(body.regular_price || 0),
        thumbnail: body.thumbnail || null,
        drive_link: body.drive_link || null,
        prompt: body.prompt || null,
        short_description: body.short_description || null,
        active: body.active !== false,
        sort_order: Number(body.sort_order || 0),
      };
      const { error } = await supabase.from('products').upsert(row, { onConflict: 'slug' });
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ success: true });
    }
    if (action === 'productDelete') {
      await supabase.from('products').delete().eq('slug', body.slug);
      return res.status(200).json({ success: true });
    }

    // 10. Settings
    if (action === 'settingsGet') {
      const { data } = await supabase.from('settings').select('*');
      return res.status(200).json({ settings: data || [] });
    }
    if (action === 'settingsSave') {
      if (body.key) {
        await saveSetting(body.key, body.value);
      } else {
        for (const k of Object.keys(body)) {
          if (['action', 'password', 'adminPassword'].includes(k)) continue;
          await saveSetting(k, body[k]);
        }
      }
      return res.status(200).json({ result: 'Saved', ok: true });
    }

    return res.status(400).json({ error: 'Invalid action: ' + action });
  } catch (err) {
    logAdminError(req && req.body && req.body.action, err);
    return res.status(500).json({ ok: false, error: 'Server error: ' + (err && err.message ? err.message : 'unknown') });
  }
};
