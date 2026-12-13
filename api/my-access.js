// /api/my-access.js
// Google লগইন করা ইউজারের টোকেন যাচাই করে তার কেনা কোর্স ফেরত দেয়।

let _supabase = null;
function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = require('@supabase/supabase-js');
  _supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  return _supabase;
}

async function getUserFromToken(token) {
  try {
    const r = await fetch(process.env.SUPABASE_URL + '/auth/v1/user', {
      headers: {
        apikey: process.env.SUPABASE_ANON_KEY || '',
        Authorization: 'Bearer ' + token,
      },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u && u.email ? u : null;
  } catch (err) {
    console.error('token verify error:', err);
    return null;
  }
}

async function verifyWithZiniPay(invoiceId) {
  if (!invoiceId || !process.env.ZINIPAY_API_KEY) return null;
  try {
    const r = await fetch('https://api.zinipay.com/v1/payment/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'zini-api-key': process.env.ZINIPAY_API_KEY,
      },
      body: JSON.stringify({ invoice_id: invoiceId }),
    });
    const data = await r.json();
    return r.ok ? data : null;
  } catch (err) {
    return null;
  }
}

async function ordersForEmail(email) {
  const out = [];
  const a = await getSupabase().from('orders').select('*').ilike('customer_contact', email);
  if (a.data) out.push(...a.data);
  const b = await getSupabase().from('orders').select('*').ilike('linked_email', email);
  if (b.data) out.push(...b.data);
  const seen = new Set();
  return out.filter((o) => {
    const k = o.id || o.our_ref || o.invoice_id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method === 'GET' && req.query && req.query.config) {
    const url = (process.env.SUPABASE_URL || '').trim();
    const anonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
    if (!url || !anonKey) {
      return res.status(200).json({ enabled: false, reason: 'missing_env' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ enabled: true, url, anonKey });
  }
  const { normalizeCourse, buildContentResponse, loadOverrides } = require('../lib/course_content');
  const { uploadDataUrl } = require('../lib/hvb_upload');
  if (req.method === 'GET') {
    if (req.query && req.query.reviews) {
      const course = String(req.query.reviews || 'all').toLowerCase().trim();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
      const { data, error } = await getSupabase()
        .from('reviews')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);
      if (error) {
        return res.status(200).json({ items: [], reviews: [], count: 0, avg: 0, err: error.message });
      }
      const filtered = (data || []).filter((r) => {
        const st = String(r.status || 'approved').toLowerCase().trim();
        if (st === 'rejected' || st === 'hidden') return false;
        if (course && course !== 'all') {
          const rc = String(r.course || '').toLowerCase();
          if (rc !== course && !rc.includes(course)) return false;
        }
        return true;
      });
      const items = filtered.map((r) => ({
        id: r.id,
        name: r.name || (r.email ? r.email.split('@')[0] : 'HVB শিক্ষার্থী'),
        course: r.course || 'HVB',
        rating: Number(r.rating) || 5,
        body: r.body || r.text || r.comment || '',
        image_url: r.image_url || r.image || r.screenshot || null,
        link: r.link || r.video_url || r.work_link || null,
        status: r.status || 'approved',
        created_at: r.created_at,
      }));
      const avg = items.length ? items.reduce((a, b) => a + (Number(b.rating) || 5), 0) / items.length : 5;
      return res.status(200).json({ items, reviews: items, count: items.length, avg });
    }

    const url = process.env.SUPABASE_URL || '';
    const anonKey = process.env.SUPABASE_ANON_KEY || '';
    if (!url || !anonKey) return res.status(200).json({ enabled: false });
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({ enabled: true, url, anonKey });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const token = String(body.access_token || '').trim();
    if (!token) return res.status(401).json({ error: 'login required' });

    const user = await getUserFromToken(token);
    if (!user) return res.status(401).json({ error: 'invalid session' });

    const email = String(user.email).toLowerCase();


    // ছবি সরাসরি আপলোড (রিভিউয়ের স্ক্রিনশট) — কোনো Drive লিংক লাগে না
    if (body.action === 'upload_image') {
      const r = await uploadDataUrl(getSupabase(), 'reviews', body.data_url);
      if (r.error || !r.url) return res.status(400).json({ error: r.error || 'ছবি আপলোড করা যায়নি' });
      return res.status(200).json({ ok: true, url: r.url });
    }

    if (body.action === 'review_add') {
      const orders = await ordersForEmail(email);
      const owned = [...new Set(orders.filter((o) => o.status === 'paid').map((o) => o.course))];
      if (!owned.length) return res.status(403).json({ error: 'শুধু কোর্স কেনা শিক্ষার্থীরাই রিভিউ দিতে পারেন' });

      const course = owned.includes(String(body.course)) ? String(body.course) : owned[0];
      const rating = Math.min(5, Math.max(1, parseInt(body.rating, 10) || 5));
      const text = String(body.body || '').trim().slice(0, 1200);
      if (text.length < 10) return res.status(400).json({ error: 'রিভিউ অন্তত ১০ অক্ষরের হতে হবে' });
      const httpOnly = (v) => (/^https?:\/\//i.test(String(v || '').trim()) ? String(v).trim().slice(0, 600) : null);

      const row = {
        course,
        email,
        name: String(body.name || email.split('@')[0]).slice(0, 80),
        rating,
        body: text,
        image_url: httpOnly(body.image_url),
        link: httpOnly(body.link),
        status: 'pending',
      };

      const { error } = await getSupabase().from('reviews').insert(row);
      if (error) {
        console.error('review insert error:', error);
        return res.status(500).json({ error: 'রিভিউ সেভ করা যায়নি' });
      }
      return res.status(200).json({ ok: true, msg: 'আপনার রিভিউ সফলভাবে জমা হয়েছে। অ্যাডমিন অ্যাপ্রুভ করার পর ওয়েবসাইটে দেখা যাবে।' });
    }

    if (body.action === 'link') {
      const contact = String(body.contact || '').trim();
      if (!contact) return res.status(400).json({ error: 'contact required' });

      // Invoice ID / Order ID (UUID বা ZiniPay invoice id) — lookup-order.js এর মতো একই নিয়মে
      const looksLikeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(contact)
        || (!contact.includes('@') && /[a-z]/i.test(contact) && contact.length >= 10);

      let q = getSupabase().from('orders').select('*');
      if (looksLikeId) {
        q = q.or(`our_ref.eq.${contact},invoice_id.eq.${contact}`);
      } else if (contact.includes('@')) {
        q = q.ilike('customer_contact', contact.toLowerCase());
      } else {
        const digits = contact.replace(/[^0-9]/g, '');
        const tail = digits.slice(-10);
        if (tail.length >= 6) q = q.ilike('customer_contact', '%' + tail + '%');
        else q = q.or(`our_ref.eq.${contact},invoice_id.eq.${contact}`);
      }

      const { data } = await q.order('created_at', { ascending: false });
      const found = data || [];

      for (const o of found) {
        if (o.status !== 'paid' && o.invoice_id) {
          const v = await verifyWithZiniPay(o.invoice_id);
          if (v && String(v.status || '').toUpperCase() === 'COMPLETED') {
            await getSupabase().from('orders').update({ status: 'paid' }).eq('invoice_id', o.invoice_id);
            o.status = 'paid';
          }
        }
      }

      const paid = found.filter((o) => o.status === 'paid');
      if (!paid.length) {
        return res.status(200).json({ email, linked: 0, courses: [] });
      }
      let linkedCount = 0;
      for (const o of paid) {
        const upd = await getSupabase().from('orders').update({ linked_email: email }).eq('id', o.id);
        if (upd.error) console.error('link save error:', upd.error);
        else linkedCount++;
      }
      // linked_email সেভ না হলেও (কলাম না থাকলে) ইউজার যেন কোর্স দেখতে পায়
      const all = await ordersForEmail(email);
      const rawAll = [
        ...all.filter((o) => o.status === 'paid').map((o) => o.course),
        ...paid.map((o) => o.course),
      ];
      const courses = [...new Set(rawAll.map(normalizeCourse))];
      return res.status(200).json({ email, linked: linkedCount, courses, content: buildContentResponse(rawAll, await loadOverrides(getSupabase())) });
    }

    const orders = await ordersForEmail(email);
    for (const o of orders) {
      if (o.status !== 'paid' && o.invoice_id) {
        const v = await verifyWithZiniPay(o.invoice_id);
        if (v && String(v.status || '').toUpperCase() === 'COMPLETED') {
          await getSupabase().from('orders').update({ status: 'paid' }).eq('invoice_id', o.invoice_id);
          o.status = 'paid';
        }
      }
    }
    const rawOrders = orders.filter((o) => o.status === 'paid').map((o) => o.course);
    const courses = [...new Set(rawOrders.map(normalizeCourse))];
    
    // Return both the list of courses AND the secure content payload
    return res.status(200).json({ email, courses, content: buildContentResponse(rawOrders, await loadOverrides(getSupabase())) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error' });
  }
};
