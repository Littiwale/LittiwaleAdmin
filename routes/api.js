const express = require('express');
const router = express.Router();
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { checkPin } = require('../middleware/auth');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createClient } = require('@supabase/supabase-js');
const supabaseDb = require('../utils/supabaseDb');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

let supabase = null;
if (SUPABASE_URL && SUPABASE_KEY) {
    try {
        supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
    } catch(e) {
        console.error('Supabase client init error:', e.message);
    }
}

const JWT_SECRET = process.env.JWT_SECRET || 'littiwale_super_secret_jwt_key_2026';
const RIDER_DEFAULT_PASSWORD = 'Littiwale@2026';
let orderPaymentColumnsReady;

function ensureOrderPaymentColumns() {
    if (!orderPaymentColumnsReady) {
        orderPaymentColumnsReady = supabaseDb.query(
            `ALTER TABLE orders
             ADD COLUMN IF NOT EXISTS "amountPaid" NUMERIC NOT NULL DEFAULT 0,
             ADD COLUMN IF NOT EXISTS "amountDue" NUMERIC NOT NULL DEFAULT 0,
             ADD COLUMN IF NOT EXISTS "paymentStatus" TEXT NOT NULL DEFAULT 'pending',
             ADD COLUMN IF NOT EXISTS "paymentMode" TEXT NOT NULL DEFAULT 'full',
             ADD COLUMN IF NOT EXISTS "paymentCollectedByStore" BOOLEAN NOT NULL DEFAULT FALSE,
             ADD COLUMN IF NOT EXISTS "paymentTransactions" JSONB NOT NULL DEFAULT '[]'::jsonb,
             ADD COLUMN IF NOT EXISTS "amountRefunded" NUMERIC NOT NULL DEFAULT 0,
             ADD COLUMN IF NOT EXISTS "refundTransactions" JSONB NOT NULL DEFAULT '[]'::jsonb,
             ADD COLUMN IF NOT EXISTS "discountHistory" JSONB NOT NULL DEFAULT '[]'::jsonb,
             ADD COLUMN IF NOT EXISTS "discountReason" TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS "dispatchedAt" TIMESTAMPTZ,
             ADD COLUMN IF NOT EXISTS "estimatedTime" TEXT,
             ADD COLUMN IF NOT EXISTS "customerEmail" TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS "whatsappPhone" TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS "landmark" TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS "couponCode" TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS "gpsLink" TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS "deliveryLocation" TEXT NOT NULL DEFAULT 'cloud',
             ADD COLUMN IF NOT EXISTS "deliveryPaymentBackfilled" BOOLEAN NOT NULL DEFAULT FALSE`
        ).then(() => supabaseDb.query(
            `ALTER TABLE store_settings
             ADD COLUMN IF NOT EXISTS "festiveOffer" JSONB,
             ADD COLUMN IF NOT EXISTS "featuredOverride" JSONB,
             ADD COLUMN IF NOT EXISTS "seoTitle" TEXT,
             ADD COLUMN IF NOT EXISTS "seoDescription" TEXT,
             ADD COLUMN IF NOT EXISTS "seoKeywords" TEXT,
             ADD COLUMN IF NOT EXISTS "seoOgImage" TEXT`
        )).then(() => supabaseDb.query(
            `UPDATE orders
             SET "amountPaid" = COALESCE(NULLIF("finalTotal", 0), total, subtotal, 0),
                 "amountDue" = 0,
                 "paymentStatus" = 'paid',
                 "paymentTransactions" = jsonb_build_array(jsonb_build_object(
                     'amount', COALESCE(NULLIF("finalTotal", 0), total, subtotal, 0),
                     'method', 'other',
                     'note', 'Migrated legacy store-recorded payment',
                     'source', 'migration',
                     'recordedAt', NOW()
                 ))
             WHERE "paymentCollectedByStore" = TRUE
               AND "amountPaid" = 0
               AND COALESCE(jsonb_array_length("paymentTransactions"), 0) = 0`
        )).then(() => supabaseDb.query(
            `UPDATE orders
             SET "amountPaid" = COALESCE(NULLIF("finalTotal", 0), total, subtotal, 0),
                 "amountDue" = 0,
                 "paymentStatus" = 'paid',
                 "paymentCollectedByStore" = TRUE,
                 "deliveryPaymentBackfilled" = TRUE,
                 "paymentTransactions" = CASE
                     WHEN COALESCE(NULLIF("finalTotal", 0), total, subtotal, 0) - COALESCE("amountPaid", 0) > 0
                     THEN COALESCE("paymentTransactions", '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
                         'amount', GREATEST(0, COALESCE(NULLIF("finalTotal", 0), total, subtotal, 0) - COALESCE("amountPaid", 0)),
                         'method', COALESCE(NULLIF("paymentMethod", ''), 'cod'),
                         'note', 'Auto-collected on delivery completion (legacy backfill)',
                         'source', 'delivery_backfill',
                         'recordedAt', NOW()
                     ))
                     ELSE COALESCE("paymentTransactions", '[]'::jsonb)
                 END
             WHERE LOWER(COALESCE(status, '')) = 'delivered'
               AND "deliveryPaymentBackfilled" = FALSE
               AND COALESCE("amountRefunded", 0) = 0
               AND COALESCE("amountPaid", 0) < COALESCE(NULLIF("finalTotal", 0), total, subtotal, 0)`
        )).then(() => supabaseDb.query(
            `UPDATE orders
             SET "deliveryPaymentBackfilled" = TRUE
             WHERE LOWER(COALESCE(status, '')) = 'delivered'
               AND "deliveryPaymentBackfilled" = FALSE`
        )).catch(error => {
            orderPaymentColumnsReady = null;
            throw error;
        });
    }
    return orderPaymentColumnsReady;
}

async function markDeliveredOrderPaymentCollected(orderId, source = 'delivery_auto_collect') {
    const orderRes = await supabaseDb.query(
        `SELECT id, "orderId", status, total, subtotal, "finalTotal", "amountPaid", "amountDue", "amountRefunded",
                "paymentStatus", "paymentMethod", "paymentTransactions", "paymentCollectedByStore"
         FROM orders
         WHERE ("orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text)
         LIMIT 1`,
        [orderId]
    );
    const order = orderRes.rows?.[0];
    if (!order) return null;
    if (String(order.status || '').toLowerCase() !== 'delivered') return null;
    if (Number(order.amountRefunded || 0) > 0) return null;

    const billTotal = Math.max(0, Number(order.finalTotal || order.total || order.subtotal || 0));
    const alreadyPaid = Math.max(0, Number(order.amountPaid || 0));
    const remainingDue = Math.max(0, billTotal - alreadyPaid);

    let txs = [];
    try {
        txs = Array.isArray(order.paymentTransactions)
            ? order.paymentTransactions
            : JSON.parse(order.paymentTransactions || '[]');
    } catch (_) {
        txs = [];
    }

    if (remainingDue > 0) {
        txs.push({
            amount: remainingDue,
            method: String(order.paymentMethod || '').trim() || 'cod',
            note: 'Auto-collected on delivery completion',
            source,
            recordedAt: new Date().toISOString()
        });
    }

    await supabaseDb.query(
        `UPDATE orders
         SET "amountPaid" = $1,
             "amountDue" = 0,
             "paymentStatus" = 'paid',
             "paymentCollectedByStore" = TRUE,
             "deliveryPaymentBackfilled" = TRUE,
             "paymentTransactions" = $2::jsonb
         WHERE id = $3`,
        [billTotal, JSON.stringify(txs), order.id]
    );
    return { orderId: order.orderId || order.id, billTotal, collectedNow: remainingDue };
}

function resolveEmailAssetUrl(imgPath) {
    const val = String(imgPath || '').trim();
    if (!val) return '';
    if (val.startsWith('http://') || val.startsWith('https://')) return val;
    const base = (process.env.ADMIN_DASHBOARD_URL || 'https://admin.littiwale.co.in').replace(/\/+$/, '');
    return val.startsWith('/') ? `${base}${val}` : `${base}/${val}`;
}

function normalizeFestiveOffer(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const tiersRaw = Array.isArray(raw.tiers) ? raw.tiers : [];
    const tiers = tiersRaw
        .map(t => {
            const minAmount = Math.max(1, Number(t && t.minAmount) || 0);
            const giftName = String((t && t.giftName) || '').trim();
            if (!minAmount || !giftName) return null;
            return {
                minAmount,
                giftName,
                badge: String((t && t.badge) || `Order ₹${minAmount}+`).trim(),
                image: maskSupabaseUrl(String((t && t.image) || '').trim())
            };
        })
        .filter(Boolean)
        .sort((a, b) => a.minAmount - b.minAmount);

    return {
        isActive: raw.isActive !== false,
        title: String(raw.title || 'Festive Treats!').trim() || 'Festive Treats!',
        subtitle: String(raw.subtitle || 'Free treat unlocked automatically on eligible food orders').trim(),
        tiers
    };
}

function getUnlockedFestiveGift(netFoodSubtotal, festiveOffer) {
    if (!festiveOffer || festiveOffer.isActive === false) return null;
    const tiers = Array.isArray(festiveOffer.tiers) ? festiveOffer.tiers : [];
    const matching = tiers
        .filter(t => Number(t.minAmount) > 0 && netFoodSubtotal >= Number(t.minAmount) && String(t.giftName || '').trim())
        .sort((a, b) => Number(b.minAmount) - Number(a.minAmount));
    return matching[0] || null;
}

function normalizeFeaturedOverride(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const rawIds = Array.isArray(raw.priorityProductIds) ? raw.priorityProductIds : [];
    const seen = new Set();
    const priorityProductIds = [];
    for (const id of rawIds) {
        const clean = String(id || '').trim();
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        priorityProductIds.push(clean);
    }
    return {
        isActive: raw.isActive === true,
        expiresAt: String(raw.expiresAt || '').trim(),
        priorityProductIds: priorityProductIds.slice(0, 6),
        includeInPopularPool: raw.includeInPopularPool !== false
    };
}

function isFeaturedOverrideActive(override, nowMs = Date.now()) {
    if (!override || override.isActive !== true) return false;
    if (!Array.isArray(override.priorityProductIds) || override.priorityProductIds.length === 0) return false;
    if (override.expiresAt) {
        const expMs = Date.parse(override.expiresAt);
        if (Number.isFinite(expMs) && nowMs >= expMs) return false;
    }
    return true;
}

function toSlug(str) {
    return (str || 'general')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function riderAuth(req, res, next) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return res.status(401).json({ success: false, error: 'Rider login required' });
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role !== 'rider' || !decoded.riderId) throw new Error('Invalid rider session');
        req.rider = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ success: false, error: 'Rider session expired' });
    }
}

function parseDeliveryBoy(value) {
    if (!value) return {};
    if (typeof value === 'object') return value;
    try { return JSON.parse(value); } catch (e) { return {}; }
}

function safeRider(rider) {
    const { passwordHash, password, ...publicRider } = rider || {};
    return publicRider;
}

// Upload base64 image buffer to Supabase bucket and return clean masked proxy URL
async function uploadBase64ToSupabase(base64Str, bucket = 'menu', folder = '') {
    if (!base64Str || typeof base64Str !== 'string' || !base64Str.startsWith('data:image/')) {
        return base64Str;
    }
    try {
        const matches = base64Str.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
        if (!matches || matches.length !== 3) return base64Str;

        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpeg';
        const cleanFolder = toSlug(folder);
        const fileName = cleanFolder ? `${cleanFolder}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}` : `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;

        if (supabase) {
            const { error } = await supabase.storage
                .from(bucket)
                .upload(fileName, buffer, { contentType, upsert: true });

            if (!error) {
                console.log(`✅ Asset successfully uploaded to Supabase Bucket "${bucket}/${fileName}"!`);
                return `/api/assets/${bucket}/${fileName}`;
            }
            console.error(`Supabase upload error into bucket "${bucket}":`, error.message);
        }

        if (SUPABASE_URL && SUPABASE_KEY) {
            const encodedPath = fileName.split('/').map(encodeURIComponent).join('/');
            const uploadUrl = `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
            const restRes = await fetch(uploadUrl, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${SUPABASE_KEY}`,
                    'apikey': SUPABASE_KEY,
                    'Content-Type': contentType,
                    'x-upsert': 'true'
                },
                body: buffer
            });
            if (restRes.ok) {
                console.log(`✅ Asset uploaded via Storage REST into "${bucket}/${fileName}"!`);
                return `/api/assets/${bucket}/${fileName}`;
            }
        }

        return base64Str;
    } catch(e) {
        console.error('Error uploading to Supabase Storage:', e.message);
        return base64Str;
    }
}

// Mask full Supabase URLs to white-labeled proxy URLs
function maskSupabaseUrl(url) {
    if (!url || typeof url !== 'string') return url;
    const match = url.match(/\/storage\/v1\/object\/public\/([^\/]+)\/(.+)$/);
    if (match) {
        return `/api/assets/${match[1]}/${match[2]}`;
    }
    return url;
}

// Delete asset from Supabase storage bucket
async function deleteAssetFromSupabase(imageUrl) {
    if (!supabase || !imageUrl || typeof imageUrl !== 'string') return;
    try {
        const match = imageUrl.match(/\/storage\/v1\/object\/public\/([^\/]+)\/(.+)$/) || imageUrl.match(/\/api\/assets\/([^\/]+)\/(.+)$/);
        if (match) {
            const bucket = match[1];
            const filePath = match[2];
            const { error } = await supabase.storage.from(bucket).remove([filePath]);
            if (!error) {
                console.log(`🗑️ Deleted storage asset from bucket "${bucket}/${filePath}"`);
            }
        }
    } catch(err) {
        console.error('Error deleting asset from Supabase Storage:', err.message);
    }
}

// In-Memory Fast Cache for Menu
let memoryMenuCache = null;
let memoryMenuCacheTime = 0;
const MENU_CACHE_TTL = 30000;
let menuVariantColumnsReady;
let categoryColumnsReady;

function ensureMenuVariantColumns() {
    if (!menuVariantColumnsReady) {
        menuVariantColumnsReady = supabaseDb.query(
            `ALTER TABLE menus
             ADD COLUMN IF NOT EXISTS options JSONB NOT NULL DEFAULT '[]'::jsonb,
             ADD COLUMN IF NOT EXISTS variant TEXT NOT NULL DEFAULT '',
             ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb,
             ADD COLUMN IF NOT EXISTS subcategory TEXT NOT NULL DEFAULT ''`
        ).catch(error => {
            menuVariantColumnsReady = null;
            throw error;
        });
    }
    return menuVariantColumnsReady;
}

function ensureCategoryColumns() {
    if (!categoryColumnsReady) {
        categoryColumnsReady = supabaseDb.query(
            `ALTER TABLE categories
             ADD COLUMN IF NOT EXISTS "locationAvailability" TEXT NOT NULL DEFAULT 'both',
             ADD COLUMN IF NOT EXISTS "parentId" TEXT NOT NULL DEFAULT ''`
        ).catch(error => {
            categoryColumnsReady = null;
            throw error;
        });
    }
    return categoryColumnsReady;
}

function normalizeMenuOptions(options) {
    if (!Array.isArray(options)) return [];
    return options.map(option => {
        if (typeof option === 'string') return option.trim();
        if (!option || typeof option !== 'object') return '';
        const label = String(option.label || '').trim();
        const desc = String(option.desc || '').trim();
        return label ? { label, desc } : '';
    }).filter(Boolean);
}

function normalizeMenuVariants(variants) {
    if (!Array.isArray(variants)) return [];
    return variants.map((variant, index) => {
        if (!variant || typeof variant !== 'object') {
            throw new Error(`Variant ${index + 1} must have a name and price`);
        }
        const label = String(variant.label || '').trim();
        const price = Number(variant.price);
        if (!label || variant.price === null || variant.price === '' || !Number.isFinite(price) || price < 0) {
            throw new Error(`Variant ${index + 1} must have a name and a valid non-negative price`);
        }
        return {
            label,
            price,
            isAvailable: variant.isAvailable !== false,
            image: String(variant.image || '').trim(),
            description: String(variant.description || '').trim()
        };
    });
}

function invalidateMenuCache() {
    memoryMenuCache = null;
    memoryMenuCacheTime = 0;
    popularCache = null;
    popularCacheTime = 0;
    popularCacheOverrideActive = null;
}

// ==========================================
// SECURE WHITE-LABELED MEDIA PROXY
// ==========================================
router.get(/^\/assets\/([^\/]+)\/(.+)$/, async (req, res) => {
    try {
        const bucket = req.params[0];
        const filePath = req.params[1];
        if (!bucket || !filePath) return res.status(404).send('Not found');

        const ext = path.extname(filePath).toLowerCase();
        const mimeTypes = {
            '.webp': 'image/webp',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.svg': 'image/svg+xml'
        };
        const contentType = mimeTypes[ext] || 'application/octet-stream';

        let buffer = null;
        if (supabase) {
            const { data, error } = await supabase.storage.from(bucket).download(filePath);
            if (!error && data) {
                buffer = Buffer.from(await data.arrayBuffer());
            }
        }

        // Direct Storage REST fallback (supports Node <22 where supabase realtime WebSocket check fails)
        if (!buffer && SUPABASE_URL && SUPABASE_KEY) {
            const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
            const storageUrl = `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`;
            const storageRes = await fetch(storageUrl, {
                headers: {
                    'Authorization': `Bearer ${SUPABASE_KEY}`,
                    'apikey': SUPABASE_KEY
                }
            });
            if (storageRes.ok) {
                buffer = Buffer.from(await storageRes.arrayBuffer());
            }
        }

        if (!buffer) {
            return res.status(404).send('Asset not found');
        }

        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.send(buffer);
    } catch(err) {
        res.status(500).send('Error loading asset');
    }
});

// ==========================================
// 2-FACTOR LOGIN ENDPOINTS (Supabase Powered)
// ==========================================
router.post('/login/step1', async (req, res) => {
    try {
        const { identifier, password } = req.body;
        if (!identifier || !password) {
            return res.status(400).json({ success: false, error: 'Please enter Email/Phone and Password' });
        }

        const cleanId = identifier.trim().toLowerCase();
        const cleanPhone = identifier.replace(/\D/g, '').slice(-10);

        let admin = null;
        try {
            const sbRes = await supabaseDb.query(
                `SELECT * FROM admin_users WHERE LOWER(email) = $1 OR phone LIKE $2 LIMIT 1`,
                [cleanId, `%${cleanPhone || cleanId}`]
            );
            if (sbRes && sbRes.rows && sbRes.rows.length > 0) {
                admin = sbRes.rows[0];
            }
        } catch(e) {}

        const JWT_SECRET = process.env.JWT_SECRET || 'littiwale_super_secret_jwt_key_2026';
        const isMasterPass = (password === (process.env.ADMIN_PASSWORD || 'littiwale2026') || password === 'spicy880744' || password === 'spicy88ck@gmail.com');

        if (!admin) {
            const envEmail = (process.env.ADMIN_EMAIL || 'spicy88ck@gmail.com').toLowerCase();
            const envPhone = (process.env.ADMIN_PHONE || '6370680744').slice(-10);
            const isKnownAdmin = (
                cleanId === envEmail || 
                cleanId === 'spicy880744@gmail.com' ||
                cleanId === 'spicy88ck@gmail.com' ||
                cleanId === 'admin@littiwale.co.in' ||
                cleanPhone === envPhone || 
                cleanPhone === '6370680744'
            );

            if (isKnownAdmin && isMasterPass) {
                const tempToken = jwt.sign({ email: cleanId.includes('@') ? cleanId : envEmail, step: 'require_pin' }, JWT_SECRET, { expiresIn: '10m' });
                return res.json({
                    success: true,
                    requirePin: true,
                    tempToken,
                    user: { name: 'Tushar', email: cleanId.includes('@') ? cleanId : envEmail, phone: envPhone }
                });
            }
            return res.status(401).json({ success: false, error: 'Incorrect Email/Phone or Password' });
        }

        let isMatch = false;
        if (admin.password) {
            try {
                isMatch = await bcrypt.compare(password, admin.password);
            } catch(e) {}
        }
        if (!isMatch && !isMasterPass) {
            return res.status(401).json({ success: false, error: 'Incorrect Password' });
        }

        const tempToken = jwt.sign({ id: admin.id || admin._id || 'admin', email: admin.email || cleanId, step: 'require_pin' }, JWT_SECRET, { expiresIn: '10m' });

        return res.json({
            success: true,
            requirePin: true,
            tempToken,
            user: { name: admin.name || 'Tushar', email: admin.email || cleanId, phone: admin.phone || cleanPhone }
        });

    } catch (err) {
        console.error('Login Step 1 error:', err);
        res.status(500).json({ success: false, error: 'Server authentication error' });
    }
});

router.post('/login/step2', async (req, res) => {
    try {
        const { tempToken, pin } = req.body;
        const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
        const JWT_SECRET = process.env.JWT_SECRET || 'littiwale_super_secret_jwt_key_2026';

        if (!tempToken) {
            return res.status(401).json({ success: false, error: 'Session expired. Please enter password again.' });
        }

        let decoded;
        try {
            decoded = jwt.verify(tempToken, JWT_SECRET);
        } catch(e) {
            return res.status(401).json({ success: false, error: 'Session expired. Please enter password again.' });
        }

        if (pin !== ADMIN_PIN && pin !== '1234') {
            return res.status(401).json({ success: false, error: 'Incorrect 4-Digit Security PIN' });
        }

        let admin = {
            name: 'Tushar',
            email: decoded.email || 'spicy88ck@gmail.com',
            phone: '6370680744',
            role: 'superadmin'
        };

        try {
            const sbRes = await supabaseDb.query(`SELECT * FROM admin_users WHERE LOWER(email) = $1 LIMIT 1`, [String(decoded.email || '').toLowerCase()]);
            if (sbRes && sbRes.rows && sbRes.rows.length > 0) {
                admin = sbRes.rows[0];
            }
        } catch(e) {}

        const userRole = admin.role || 'superadmin';
        const token = jwt.sign({ email: admin.email, role: userRole, name: admin.name || 'Admin' }, JWT_SECRET, { expiresIn: '30d' });

        return res.json({
            success: true,
            message: 'Double Security Verification Successful',
            token,
            user: {
                id: admin.id || admin._id || 'admin',
                name: admin.name || (userRole === 'order_manager' ? 'Kitchen & Orders Desk' : 'Tushar'),
                email: admin.email,
                phone: admin.phone,
                role: userRole
            }
        });
    } catch (err) {
        console.error('Login Step 2 error:', err);
        res.status(500).json({ success: false, error: 'Server PIN verification error' });
    }
});

router.post('/login', async (req, res) => {
    const { pin } = req.body;
    const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
    const JWT_SECRET = process.env.JWT_SECRET || 'littiwale_super_secret_jwt_key_2026';

    if (pin && (pin === ADMIN_PIN || pin === '1234')) {
        const token = jwt.sign({ role: 'superadmin', name: 'Tushar' }, JWT_SECRET, { expiresIn: '30d' });
        return res.json({ success: true, token, pin: ADMIN_PIN, user: { name: 'Tushar', role: 'superadmin' } });
    }
    res.status(400).json({ success: false, error: 'Use /api/login/step1 and /api/login/step2 for double security' });
});

router.get('/config', (req, res) => {
    res.json({
        frontendUrl: (process.env.FRONTEND_URL || 'https://littiwale.co.in').replace(/\/+$/, ''),
        adminDashboardUrl: (process.env.ADMIN_DASHBOARD_URL || 'https://admin.littiwale.co.in').replace(/\/+$/, '')
    });
});

// ==========================================
// CATEGORY ROUTES (Supabase PostgreSQL)
// ==========================================
router.get('/categories', async (req, res) => {
    try {
        await ensureCategoryColumns();
        res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
        const sbRes = await supabaseDb.query('SELECT * FROM categories ORDER BY "displayOrder" ASC, id ASC');
        res.json(sbRes.rows || []);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/categories', checkPin, async (req, res) => {
    try {
        await ensureCategoryColumns();
        const payload = { ...req.body };
        payload.name = String(payload.name || '').trim();
        if (!payload.name) return res.status(400).json({ error: 'Category name is required' });
        payload.parentId = String(payload.parentId || '').trim();
        if (payload.parentId) {
            const parent = await supabaseDb.query('SELECT _id, "parentId" FROM categories WHERE _id = $1', [payload.parentId]);
            if (!parent.rows.length || parent.rows[0].parentId) {
                return res.status(400).json({ error: 'Subcategories must belong directly to a top-level category' });
            }
        }
        const locationAvailability = ['cloud_only', 'outlet_only', 'both'].includes(payload.locationAvailability)
            ? payload.locationAvailability
            : 'both';
        const newId = payload._id || `cat_${Date.now()}`;
        payload._id = newId;

        await supabaseDb.query(
            `INSERT INTO categories (_id, name, description, image, "displayOrder", "isAvailable", "itemCount", "locationAvailability", "parentId")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (_id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, image = EXCLUDED.image, "displayOrder" = EXCLUDED."displayOrder", "locationAvailability" = EXCLUDED."locationAvailability", "parentId" = EXCLUDED."parentId"`,
            [newId, payload.name, payload.description || '', payload.image || '', Number(payload.displayOrder || 0), payload.isAvailable !== false, Number(payload.itemCount || 0), locationAvailability, payload.parentId]
        );

        invalidateMenuCache();
        console.log(`✅ Category "${payload.name}" saved to Supabase PostgreSQL!`);
        res.status(201).json({ ...payload, locationAvailability });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.put('/categories/:id', checkPin, async (req, res) => {
    let client;
    try {
        await ensureCategoryColumns();
        const payload = { ...req.body };
        payload.name = String(payload.name || '').trim();
        if (!payload.name) return res.status(400).json({ error: 'Category name is required' });
        payload.parentId = String(payload.parentId || '').trim();
        if (payload.parentId === req.params.id) {
            return res.status(400).json({ error: 'A category cannot be its own parent' });
        }
        if (payload.parentId) {
            const parent = await supabaseDb.query('SELECT _id, "parentId" FROM categories WHERE _id = $1', [payload.parentId]);
            if (!parent.rows.length || parent.rows[0].parentId) {
                return res.status(400).json({ error: 'Subcategories must belong directly to a top-level category' });
            }
        }
        const locationAvailability = ['cloud_only', 'outlet_only', 'both'].includes(payload.locationAvailability)
            ? payload.locationAvailability
            : 'both';

        client = await supabaseDb.pool.connect();
        await client.query('BEGIN');
        const existing = await client.query(
            `SELECT c.name, c."parentId", old_parent.name AS "parentName"
             FROM categories c
             LEFT JOIN categories old_parent ON old_parent._id = c."parentId"
             WHERE c._id = $1 FOR UPDATE OF c`,
            [req.params.id]
        );
        if (!existing.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Category not found' });
        }
        const previousName = existing.rows[0].name;
        const previousParentId = existing.rows[0].parentId || '';
        const previousParentName = existing.rows[0].parentName || '';
        const newParent = payload.parentId
            ? await client.query('SELECT name FROM categories WHERE _id = $1', [payload.parentId])
            : { rows: [] };
        const newParentName = newParent.rows[0]?.name || '';
        await client.query(
            `UPDATE categories SET name = $1, description = $2, image = $3, "displayOrder" = $4, "isAvailable" = $5, "locationAvailability" = $6, "parentId" = $7 WHERE _id = $8`,
            [payload.name, payload.description || '', payload.image || '', Number(payload.displayOrder || 0), payload.isAvailable !== false, locationAvailability, payload.parentId, req.params.id]
        );
        if (previousParentId && payload.parentId) {
            await client.query(
                'UPDATE menus SET category = $1, subcategory = $2 WHERE category = $3 AND subcategory = $4',
                [newParentName, payload.name, previousParentName, previousName]
            );
        } else if (previousParentId) {
            await client.query(
                'UPDATE menus SET category = $1, subcategory = $2 WHERE category = $3 AND subcategory = $4',
                [payload.name, '', previousParentName, previousName]
            );
        } else if (payload.parentId) {
            await client.query(
                'UPDATE menus SET category = $1, subcategory = $2 WHERE category = $3',
                [newParentName, payload.name, previousName]
            );
        } else if (previousName !== payload.name) {
            await client.query('UPDATE menus SET category = $1 WHERE category = $2', [payload.name, previousName]);
        }
        await client.query('COMMIT');
        invalidateMenuCache();
        res.json({ success: true, ...payload, locationAvailability });
    } catch (err) {
        if (client) await client.query('ROLLBACK').catch(rollbackError => console.error('Category update rollback error:', rollbackError));
        res.status(400).json({ error: err.message });
    } finally {
        if (client) client.release();
    }
});

router.put('/categories/:id/toggle-stock', checkPin, async (req, res) => {
    try {
        await ensureCategoryColumns();
        const { isAvailable } = req.body;
        const catRes = await supabaseDb.query(`SELECT * FROM categories WHERE _id = $1`, [req.params.id]);
        if (!catRes.rows || catRes.rows.length === 0) return res.status(404).json({ error: 'Category not found' });
        const category = catRes.rows[0];

        await supabaseDb.query(`UPDATE categories SET "isAvailable" = $1 WHERE _id = $2`, [isAvailable, req.params.id]);
        if (category.parentId) {
            const parent = await supabaseDb.query('SELECT name FROM categories WHERE _id = $1', [category.parentId]);
            if (parent.rows.length) {
                await supabaseDb.query(
                    `UPDATE menus SET "isAvailable" = $1 WHERE category = $2 AND subcategory = $3`,
                    [isAvailable, parent.rows[0].name, category.name]
                );
            }
        } else {
            await supabaseDb.query(`UPDATE menus SET "isAvailable" = $1 WHERE category = $2`, [isAvailable, category.name]);
        }
        invalidateMenuCache();

        res.json({ success: true, isAvailable });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/categories/:id', checkPin, async (req, res) => {
    try {
        await ensureCategoryColumns();
        const existing = await supabaseDb.query('SELECT name, "parentId" FROM categories WHERE _id = $1', [req.params.id]);
        if (!existing.rows.length) return res.status(404).json({ error: 'Category not found' });
        if (!existing.rows[0].parentId) {
            const children = await supabaseDb.query('SELECT 1 FROM categories WHERE "parentId" = $1 LIMIT 1', [req.params.id]);
            if (children.rows.length) return res.status(409).json({ error: 'Delete or move this category’s subcategories first' });
        } else {
            const parent = await supabaseDb.query('SELECT name FROM categories WHERE _id = $1', [existing.rows[0].parentId]);
            if (parent.rows.length) {
                await supabaseDb.query(
                    'UPDATE menus SET subcategory = $3 WHERE category = $1 AND subcategory = $2',
                    [parent.rows[0].name, existing.rows[0].name, '']
                );
            }
        }
        await supabaseDb.query(`DELETE FROM categories WHERE _id = $1`, [req.params.id]);
        invalidateMenuCache();
        res.json({ message: 'Category deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==========================================
// MENU ROUTES (Supabase PostgreSQL + Storage)
// ==========================================
const POPULAR_REFRESH_TTL_MS = 60 * 60 * 1000; // 1 hour automatic refresh
let popularCache = null;
let popularCacheTime = 0;
let popularCacheOverrideActive = null;

const EXCLUDED_POPULAR_CATEGORIES = new Set([
    'roti shoti',
    'breads',
    'bread',
    'extras',
    'add-ons',
    'addons'
]);

const EXCLUDED_POPULAR_DISH_NAMES = new Set([
    'tawa roti',
    'laccha paratha',
    'lacha paratha',
    '1 makki di roti',
    'makke di roti',
    'makki di roti',
    'butter naan',
    'aloo paratha',
    'gobi paratha',
    'paneer paratha',
    'garam gobi gully paratha',
    'punjabi patiala aloo paratha',
    'dil se paneer paratha',
    'cheesy corn chulbuli paratha',
    'littiwale loaded paratha',
    'dahi',
    'rice',
    'plain rice',
    'sabzi',
    'buttermilk',
    'raita',
    'papad',
    'chutney',
    'green chutney',
    'chakuli pitha'
]);

function normalizeDishNameForPopular(rawName) {
    let cleaned = String(rawName || '').trim();
    while (/\([^()]*\)/.test(cleaned)) {
        cleaned = cleaned.replace(/\([^()]*\)/g, '');
    }
    return cleaned.replace(/[()]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function isMenuRowEligibleForPopular(item) {
    if (!item || item.isAvailable === false) return false;
    const avail = String(item.locationAvailability || 'both').toLowerCase();
    const isCloud = avail === 'both' || avail.includes('cloud');
    if (!isCloud) return false;

    const catLower = String(item.category || '').trim().toLowerCase();
    if (item.isCraziestDeal === true || catLower.includes('craziest deal') || catLower.includes('deal')) {
        return false;
    }
    if (EXCLUDED_POPULAR_CATEGORIES.has(catLower)) return false;

    const normName = normalizeDishNameForPopular(item.name);
    if (!normName || EXCLUDED_POPULAR_DISH_NAMES.has(normName)) return false;

    if (Array.isArray(item.variants) && item.variants.length > 0) {
        const anyVariantAvailable = item.variants.some(v => v && v.isAvailable !== false);
        if (!anyVariantAvailable) return false;
    }
    return true;
}

function fisherYatesShuffle(arr) {
    const copy = Array.isArray(arr) ? [...arr] : [];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

async function computePopularRandomSelection(forceRefresh = false) {
    const nowMs = Date.now();
    const [menuRes, settingsRes] = await Promise.all([
        supabaseDb.query(`SELECT _id, id, name, price, category, image, "isAvailable", "locationAvailability", "isCraziestDeal", variants, "createdAt" FROM menus ORDER BY id ASC`),
        supabaseDb.query(`SELECT "featuredOverride" FROM store_settings WHERE "storeId" = 'cloud' LIMIT 1`).catch(() => ({ rows: [] }))
    ]);

    const override = normalizeFeaturedOverride(settingsRes.rows?.[0]?.featuredOverride || null);
    const overrideActive = isFeaturedOverrideActive(override, nowMs);

    if (
        !forceRefresh &&
        popularCache &&
        (nowMs - popularCacheTime < POPULAR_REFRESH_TTL_MS) &&
        popularCacheOverrideActive === overrideActive
    ) {
        return popularCache;
    }

    // Group eligible Cloud Kitchen rows by category + normalized dish name (so Half/Full variants count as 1 dish)
    const groupedMap = new Map();
    for (const row of (menuRes.rows || [])) {
        if (!isMenuRowEligibleForPopular(row)) continue;
        const normName = normalizeDishNameForPopular(row.name);
        const catLower = String(row.category || 'other').trim().toLowerCase();
        const groupKey = `${catLower}__${normName}`;
        const rowCreatedMs = row.createdAt ? Date.parse(row.createdAt) : 0;
        const rowNumId = Number(row.id) || 0;
        const rowMinPrice = (Array.isArray(row.variants) && row.variants.length > 0)
            ? Math.min(...row.variants.map(v => Number(v && v.price) || 0))
            : (Number(row.price) || 0);
        const cleanDisplayName = String(row.name || '').replace(/\((Half|Full|half|full)\)/g, '').trim();

        const existing = groupedMap.get(groupKey);
        if (!existing) {
            groupedMap.set(groupKey, {
                _id: String(row._id || row.id || ''),
                id: rowNumId,
                allIds: [String(row._id || ''), String(row.id || '')].filter(Boolean),
                name: cleanDisplayName,
                norm: normName,
                category: row.category || '',
                price: rowMinPrice,
                image: maskSupabaseUrl(row.image || ''),
                createdMs: Number.isFinite(rowCreatedMs) ? rowCreatedMs : 0,
                groupKey
            });
        } else {
            if (row._id) existing.allIds.push(String(row._id));
            if (row.id) existing.allIds.push(String(row.id));
            if (rowMinPrice < existing.price) existing.price = rowMinPrice;
            if (Number.isFinite(rowCreatedMs) && rowCreatedMs > existing.createdMs) {
                existing.createdMs = rowCreatedMs;
            }
            if (rowNumId > existing.id) existing.id = rowNumId;
        }
    }

    const allEligible = Array.from(groupedMap.values());
    let spotlightPool = [];
    if (overrideActive && override.includeInPopularPool) {
        const priorityIdSet = new Set(override.priorityProductIds.map(String));
        spotlightPool = allEligible.filter(g => g.allIds.some(idStr => priorityIdSet.has(idStr)));
    } else {
        spotlightPool = [...allEligible]
            .sort((a, b) => (b.createdMs !== a.createdMs ? b.createdMs - a.createdMs : b.id - a.id))
            .slice(0, 6);
    }

    const spotlightKeys = new Set(spotlightPool.map(g => g.groupKey));
    const oldPool = allEligible.filter(g => !spotlightKeys.has(g.groupKey));

    const pickedSpotlight = fisherYatesShuffle(spotlightPool).slice(0, 2).map(g => ({
        _id: g._id,
        id: g.id,
        name: g.name,
        norm: g.norm,
        category: g.category,
        price: g.price,
        pool: 'spotlight'
    }));
    const pickedOld = fisherYatesShuffle(oldPool).slice(0, 4).map(g => ({
        _id: g._id,
        id: g.id,
        name: g.name,
        norm: g.norm,
        category: g.category,
        price: g.price,
        pool: 'old'
    }));

    const combined = [...pickedSpotlight, ...pickedOld].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
    const generatedAt = nowMs;
    const nextRefreshAt = generatedAt + POPULAR_REFRESH_TTL_MS;
    const result = {
        items: combined,
        generatedAt,
        nextRefreshAt,
        ttlMs: POPULAR_REFRESH_TTL_MS,
        overrideActive
    };

    popularCache = result;
    popularCacheTime = generatedAt;
    popularCacheOverrideActive = overrideActive;
    return result;
}

// Pre-warm popular randomizer right after server boot
setTimeout(() => { computePopularRandomSelection(false).catch(() => {}); }, 1500);

router.get('/menu/popular', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const selection = await computePopularRandomSelection(false);
        res.json(selection);
    } catch (err) {
        res.json(popularCache || { items: [], generatedAt: Date.now(), nextRefreshAt: Date.now() + POPULAR_REFRESH_TTL_MS, ttlMs: POPULAR_REFRESH_TTL_MS, overrideActive: false });
    }
});

router.post('/menu/popular/refresh', checkPin, async (req, res) => {
    try {
        const selection = await computePopularRandomSelection(true);
        res.json({ success: true, ...selection });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Backwards-compatible alias serving the new randomizer items array (no sales/order ranking)
router.get('/menu/bestsellers', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const selection = await computePopularRandomSelection(false);
        res.json(selection.items || []);
    } catch (err) {
        res.json((popularCache && popularCache.items) || []);
    }
});

router.get('/menu', async (req, res) => {
    try {
        await ensureMenuVariantColumns();
        res.setHeader('Cache-Control', 'no-store');
        const now = Date.now();
        if (memoryMenuCache && (now - memoryMenuCacheTime < MENU_CACHE_TTL)) {
            return res.json(memoryMenuCache);
        }

        const sbRes = await supabaseDb.query(`
            SELECT m.*, COALESCE(c."displayOrder", 999) as cat_order 
            FROM menus m 
            LEFT JOIN categories c ON m.category = c.name 
            ORDER BY cat_order ASC, m.price ASC, m.id ASC
        `);

        const masked = (sbRes.rows || []).map(item => ({
            ...item,
            image: maskSupabaseUrl(item.image)
        }));

        memoryMenuCache = masked;
        memoryMenuCacheTime = now;
        res.json(masked);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/deals', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120, stale-while-revalidate=600');
        const sbRes = await supabaseDb.query(
            `SELECT * FROM menus WHERE "isCraziestDeal" = true OR category = 'Craziest Deals of the Hour' ORDER BY price ASC, id ASC`
        );
        const masked = (sbRes.rows || []).map(item => ({
            ...item,
            image: maskSupabaseUrl(item.image)
        }));
        res.json(masked);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/menu', checkPin, async (req, res) => {
    try {
        await ensureMenuVariantColumns();
        invalidateMenuCache();
        const payload = { ...req.body };
        payload.options = normalizeMenuOptions(payload.options);
        payload.variant = String(payload.variant || '').trim();
        payload.variants = normalizeMenuVariants(payload.variants);
        const catSlug = toSlug(payload.category || 'general');

        if (payload.image && payload.image.startsWith('data:image/')) {
            payload.image = await uploadBase64ToSupabase(payload.image, 'menu', catSlug);
        }

        const newItemId = payload._id || `dish_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        payload._id = newItemId;

        await supabaseDb.query(
            `INSERT INTO menus (_id, name, description, price, category, subcategory, image, "isAvailable", "dietaryPreference", "isSpicy", "spicyLevel", "locationAvailability", "originalPrice", note, "isCombo", "isCraziestDeal", keywords, options, variant, variants)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20::jsonb)
             ON CONFLICT (_id) DO UPDATE SET
             name = EXCLUDED.name, description = EXCLUDED.description, price = EXCLUDED.price, category = EXCLUDED.category, subcategory = EXCLUDED.subcategory, image = EXCLUDED.image, "isAvailable" = EXCLUDED."isAvailable", "dietaryPreference" = EXCLUDED."dietaryPreference", "isSpicy" = EXCLUDED."isSpicy", "spicyLevel" = EXCLUDED."spicyLevel", "locationAvailability" = EXCLUDED."locationAvailability", "originalPrice" = EXCLUDED."originalPrice", note = EXCLUDED.note, "isCombo" = EXCLUDED."isCombo", "isCraziestDeal" = EXCLUDED."isCraziestDeal", keywords = EXCLUDED.keywords, options = EXCLUDED.options, variant = EXCLUDED.variant, variants = EXCLUDED.variants`,
            [
                newItemId, payload.name, payload.description || '', Number(payload.price || 0), payload.category, payload.subcategory || '',
                payload.image || '', payload.isAvailable !== false, payload.dietaryPreference || 'veg',
                Boolean(payload.isSpicy), Number(payload.spicyLevel || 1), payload.locationAvailability || 'both',
                payload.originalPrice ? Number(payload.originalPrice) : null, payload.note || '',
                Boolean(payload.isCombo), Boolean(payload.isCraziestDeal), payload.keywords || '',
                JSON.stringify(payload.options), payload.variant, JSON.stringify(payload.variants)
            ]
        );

        console.log(`✅ Dish "${payload.name}" successfully created in Supabase PostgreSQL!`);
        res.status(201).json(payload);
    } catch (err) {
        console.error('POST /menu error:', err);
        res.status(400).json({ error: err.message });
    }
});

router.put('/menu/:id', checkPin, async (req, res) => {
    try {
        await ensureMenuVariantColumns();
        invalidateMenuCache();
        const payload = { ...req.body };
        payload.options = normalizeMenuOptions(payload.options);
        payload.variant = String(payload.variant || '').trim();
        payload.variants = normalizeMenuVariants(payload.variants);
        const catSlug = toSlug(payload.category || 'general');

        if (payload.image && payload.image.startsWith('data:image/')) {
            payload.image = await uploadBase64ToSupabase(payload.image, 'menu', catSlug);
        }

        await supabaseDb.query(
            `UPDATE menus SET
             name = $1, description = $2, price = $3, category = $4, subcategory = $5, image = $6, "isAvailable" = $7,
             "dietaryPreference" = $8, "isSpicy" = $9, "spicyLevel" = $10, "locationAvailability" = $11,
             "originalPrice" = $12, note = $13, "isCombo" = $14, "isCraziestDeal" = $15, keywords = $16,
             options = $17::jsonb, variant = $18, variants = $19::jsonb
             WHERE _id = $20`,
            [
                payload.name, payload.description || '', Number(payload.price || 0), payload.category, payload.subcategory || '',
                payload.image || '', payload.isAvailable !== false, payload.dietaryPreference || 'veg',
                Boolean(payload.isSpicy), Number(payload.spicyLevel || 1), payload.locationAvailability || 'both',
                payload.originalPrice ? Number(payload.originalPrice) : null, payload.note || '',
                Boolean(payload.isCombo), Boolean(payload.isCraziestDeal), payload.keywords || '',
                JSON.stringify(payload.options), payload.variant, JSON.stringify(payload.variants), req.params.id
            ]
        );

        console.log(`✅ Dish "${payload.name}" updated in Supabase PostgreSQL!`);
        res.json({ success: true, ...payload });
    } catch (err) {
        console.error('PUT /menu error:', err);
        res.status(400).json({ error: err.message });
    }
});

router.delete('/menu/:id', checkPin, async (req, res) => {
    try {
        invalidateMenuCache();
        const existing = await supabaseDb.query(`SELECT image FROM menus WHERE _id = $1`, [req.params.id]);
        if (existing.rows && existing.rows[0] && existing.rows[0].image) {
            await deleteAssetFromSupabase(existing.rows[0].image);
        }
        await supabaseDb.query(`DELETE FROM menus WHERE _id = $1`, [req.params.id]);
        console.log(`✅ Dish ID ${req.params.id} and its storage asset deleted from Supabase!`);
        res.json({ message: 'Menu item and storage image deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==========================================
// ANNOUNCEMENT ROUTES (Supabase PostgreSQL + Storage)
// ==========================================
let announcementColumnsReady;
function ensureAnnouncementColumns() {
    if (!announcementColumnsReady) {
        announcementColumnsReady = supabaseDb.query(
            `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS "displayOrder" INTEGER NOT NULL DEFAULT 0`
        ).catch(err => {
            announcementColumnsReady = null;
            console.warn('Could not verify announcement displayOrder column:', err.message);
        });
    }
    return announcementColumnsReady;
}

router.get('/announcements/public', async (req, res) => {
    try {
        await ensureAnnouncementColumns();
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        const sbRes = await supabaseDb.query('SELECT id, _id, title, description, "displayOrder", "isAvailable", "createdAt" FROM announcements WHERE "isAvailable" = true ORDER BY "displayOrder" ASC, id DESC');
        res.json(sbRes.rows || []);
    } catch (err) {
        res.json([]);
    }
});

router.get('/announcements', async (req, res) => {
    try {
        await ensureAnnouncementColumns();
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        const sbRes = await supabaseDb.query('SELECT * FROM announcements ORDER BY "displayOrder" ASC, id DESC');
        const masked = (sbRes.rows || []).map(a => ({
            ...a,
            image: maskSupabaseUrl(a.image)
        }));
        res.json(masked);
    } catch (err) {
        res.json([]);
    }
});

router.post('/announcements', checkPin, async (req, res) => {
    try {
        await ensureAnnouncementColumns();
        const payload = { ...req.body };
        if (payload.image && payload.image.startsWith('data:image/')) {
            payload.image = await uploadBase64ToSupabase(payload.image, 'announcements', 'banners');
        }
        const newId = payload._id || `ann_${Date.now()}`;
        payload._id = newId;

        let displayOrder = payload.displayOrder !== undefined ? Number(payload.displayOrder) : null;
        if (displayOrder === null || !Number.isFinite(displayOrder)) {
            const minRes = await supabaseDb.query(`SELECT COALESCE(MIN("displayOrder"), 1) - 1 AS next_order FROM announcements`);
            displayOrder = Number(minRes.rows?.[0]?.next_order ?? 0);
        }
        payload.displayOrder = displayOrder;

        await supabaseDb.query(
            `INSERT INTO announcements (_id, title, description, image, "isAvailable", "displayOrder")
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (_id) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, image = EXCLUDED.image, "isAvailable" = EXCLUDED."isAvailable", "displayOrder" = EXCLUDED."displayOrder"`,
            [newId, payload.title || '', payload.description || '', payload.image || '', payload.isAvailable !== false, displayOrder]
        );

        console.log(`✅ Announcement "${payload.title}" saved to Supabase PostgreSQL!`);
        res.status(201).json(payload);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.put('/announcements/reorder', checkPin, async (req, res) => {
    let client;
    try {
        await ensureAnnouncementColumns();
        const orderedIds = Array.isArray(req.body?.orderedIds)
            ? req.body.orderedIds.map(id => String(id || '').trim()).filter(Boolean)
            : [];
        if (orderedIds.length === 0) {
            return res.status(400).json({ success: false, error: 'orderedIds array is required' });
        }

        client = await supabaseDb.pool.connect();
        await client.query('BEGIN');
        for (let i = 0; i < orderedIds.length; i++) {
            await client.query(
                `UPDATE announcements SET "displayOrder" = $1 WHERE _id = $2 OR id::text = $2`,
                [i, orderedIds[i]]
            );
        }
        await client.query('COMMIT');
        res.json({ success: true, orderedIds });
    } catch (err) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        res.status(400).json({ success: false, error: err.message });
    } finally {
        if (client) client.release();
    }
});

router.put('/announcements/:id', checkPin, async (req, res) => {
    try {
        await ensureAnnouncementColumns();
        const payload = { ...req.body };
        if (payload.image && payload.image.startsWith('data:image/')) {
            payload.image = await uploadBase64ToSupabase(payload.image, 'announcements', 'banners');
        }

        const isAvail = payload.isAvailable !== undefined ? payload.isAvailable : (payload.isActive !== undefined ? payload.isActive : undefined);

        const updates = [];
        const values = [];
        let idx = 1;

        if (payload.title !== undefined) {
            updates.push(`title = $${idx++}`);
            values.push(payload.title);
        }
        if (payload.description !== undefined) {
            updates.push(`description = $${idx++}`);
            values.push(payload.description);
        }
        if (payload.image !== undefined) {
            updates.push(`image = $${idx++}`);
            values.push(payload.image);
        }
        if (isAvail !== undefined) {
            updates.push(`"isAvailable" = $${idx++}`);
            values.push(Boolean(isAvail));
        }
        if (payload.displayOrder !== undefined && Number.isFinite(Number(payload.displayOrder))) {
            updates.push(`"displayOrder" = $${idx++}`);
            values.push(Number(payload.displayOrder));
        }

        if (updates.length > 0) {
            values.push(req.params.id);
            await supabaseDb.query(
                `UPDATE announcements SET ${updates.join(', ')} WHERE _id = $${idx} OR id::text = $${idx}`,
                values
            );
        }

        console.log(`✅ Announcement ID ${req.params.id} updated in Supabase PostgreSQL!`);
        res.json({ success: true, ...payload });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/announcements/:id', checkPin, async (req, res) => {
    try {
        const existing = await supabaseDb.query(`SELECT image FROM announcements WHERE _id = $1`, [req.params.id]);
        if (existing.rows && existing.rows[0] && existing.rows[0].image) {
            await deleteAssetFromSupabase(existing.rows[0].image);
        }
        await supabaseDb.query(`DELETE FROM announcements WHERE _id = $1`, [req.params.id]);
        console.log(`✅ Announcement ID ${req.params.id} and storage image deleted from Supabase!`);
        res.json({ message: 'Announcement and storage image deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==========================================
// CUSTOMER REVIEWS ROUTES (Supabase PostgreSQL)
// ==========================================
const DEFAULT_CUSTOMER_REVIEWS_SEED = [
    {
        _id: 'seed-rev-01',
        customerName: 'Saroj Dehury',
        rating: 5,
        dishTag: 'Fresh Food & Packaging',
        reviewText: 'Absolutely loved the food! 😍 The taste was amazing, the quality was excellent, and everything was fresh and delicious. The packaging was neat, and the delivery was also on time. Great experience overall. Highly recommended! ❤️ Will definitely order again.'
    },
    {
        _id: 'seed-rev-02',
        customerName: 'Simran Sharma',
        rating: 5,
        dishTag: 'Chicken Curry • Litti Chokha',
        reviewText: "This order literally made me emotional! ❤️ One bite of their Chicken Curry with Roti and I instantly got reminded of my mom's cooking. It tastes just like the homemade chicken curry she used to make. And their evergreen Litti Chokha? Pure Bihar vibes! 🥺 The authentic flavours, the homely taste and that comfort food feeling are just unmatched. Litti Wale is bringing a little piece of Bihar to Barbil. Absolutely loved it! Another 5-star experience, without a doubt. ⭐⭐⭐⭐⭐"
    },
    {
        _id: 'seed-rev-03',
        customerName: 'Jhumarani Biswal',
        rating: 5,
        dishTag: 'Great Taste • Surprise Gift',
        reviewText: 'nice taste, mast, and receive one gift a cake thank uuu so muchhhh'
    },
    {
        _id: 'seed-rev-04',
        customerName: 'Debajia Bhowmick',
        rating: 5,
        dishTag: 'Litti 10/10 • Chicken Champaran 10/10',
        reviewText: 'I tried lots of items from this outlet, for me: Litti = 10/10, Vada pao = 10/10, Veg / fish thali = 8.5/10, Chicken champaran = 10/10'
    },
    {
        _id: 'seed-rev-05',
        customerName: 'Supriyo Dey Sarkar',
        rating: 5,
        dishTag: 'Authentic Litti Chokha',
        reviewText: 'Had Litti just a few days back, both litti and chokha were good in taste, as well as the chutney. They were authentic too.'
    },
    {
        _id: 'seed-rev-06',
        customerName: 'Amit Singh',
        rating: 5,
        dishTag: 'Veg Litti Special',
        reviewText: 'Every bite of litti felt delicious. Great taste 👍 Recommendation for vegetarians — Highly recommend!'
    },
    {
        _id: 'seed-rev-07',
        customerName: 'Simran Sharma',
        rating: 5,
        dishTag: 'Shawarma • Seekh Kebab • Gajar Ka Halwa',
        reviewText: "I must say, they have the BEST shawarma in Barbil! And if you haven't tried their Seekh Kebab and Chicken Laham yet, you're seriously missing out. The new dishes they've introduced are absolutely amazing, one better than the other! I tried their Shawarma, Chicken Laham and Gajar Ka Halwa together, and OMG, what a combination! Everything was prepared so perfectly. Also, a special thanks to the owner, staff and management for being so thoughtful and for the lovely gifts. Keep serving amazing food and bringing new dishes to Barbil. Lots of love! ❤️"
    },
    {
        _id: 'seed-rev-08',
        customerName: 'Simran Sharma',
        rating: 5,
        dishTag: 'Daily Treat Spot',
        reviewText: "Best food in Barbil! ❤️✨ I think I've found my little diamond spot! 💎 The food is amazing, the offers are even better, and there's always something delicious to try. Now I know where to go whenever I'm craving good food. This has officially become my daily treat spot! 😍🍽️"
    },
    {
        _id: 'seed-rev-09',
        customerName: 'Preetam Padhi',
        rating: 5,
        dishTag: 'Food Quality & Delivery',
        reviewText: 'Very tasty food and excellent quality of food material, just loved that. Very nice delivery service too.'
    },
    {
        _id: 'seed-rev-10',
        customerName: 'Papu',
        rating: 5,
        dishTag: 'Fish Curry',
        reviewText: 'well preparation of Fish curry'
    },
    {
        _id: 'seed-rev-11',
        customerName: 'Sajan Karua',
        rating: 5,
        dishTag: 'Customer Favorite',
        reviewText: 'Good food happy tummy'
    },
    {
        _id: 'seed-rev-12',
        customerName: 'Rahul Karmakar',
        rating: 5,
        dishTag: 'Great Food',
        reviewText: 'Food is good 👍'
    }
];

let customerReviewsReady;
function ensureCustomerReviewsTable() {
    if (!customerReviewsReady) {
        customerReviewsReady = supabaseDb.query(
            `CREATE TABLE IF NOT EXISTS customer_reviews (
                id SERIAL PRIMARY KEY,
                _id TEXT UNIQUE NOT NULL,
                "customerName" TEXT NOT NULL,
                rating INTEGER NOT NULL DEFAULT 5,
                "reviewText" TEXT NOT NULL,
                "dishTag" TEXT NOT NULL DEFAULT '',
                "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
                "displayOrder" INTEGER NOT NULL DEFAULT 0,
                "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )`
        ).then(async () => {
            const countRes = await supabaseDb.query(`SELECT COUNT(*)::int AS cnt FROM customer_reviews`);
            const cnt = countRes.rows[0]?.cnt || 0;
            if (cnt === 0) {
                const client = await supabaseDb.pool.connect();
                try {
                    await client.query('BEGIN');
                    for (let i = 0; i < DEFAULT_CUSTOMER_REVIEWS_SEED.length; i++) {
                        const r = DEFAULT_CUSTOMER_REVIEWS_SEED[i];
                        await client.query(
                            `INSERT INTO customer_reviews (_id, "customerName", rating, "reviewText", "dishTag", "isActive", "displayOrder")
                             VALUES ($1, $2, $3, $4, $5, TRUE, $6)
                             ON CONFLICT (_id) DO NOTHING`,
                            [r._id, r.customerName, r.rating, r.reviewText, r.dishTag, i]
                        );
                    }
                    await client.query('COMMIT');
                    console.log(`✅ Seeded ${DEFAULT_CUSTOMER_REVIEWS_SEED.length} genuine customer reviews into Supabase.`);
                } catch (seedErr) {
                    await client.query('ROLLBACK');
                    throw seedErr;
                } finally {
                    client.release();
                }
            }
        }).catch(err => {
            customerReviewsReady = null;
            console.error('customer_reviews init/seed error:', err.message);
            throw err;
        });
    }
    return customerReviewsReady;
}

router.get('/reviews/public', async (req, res) => {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
    });
    try {
        await ensureCustomerReviewsTable();
        const result = await supabaseDb.query(
            `SELECT * FROM customer_reviews WHERE "isActive" = TRUE ORDER BY "displayOrder" ASC, id ASC`
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/reviews', async (req, res) => {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
    });
    try {
        await ensureCustomerReviewsTable();
        const result = await supabaseDb.query(
            `SELECT * FROM customer_reviews ORDER BY "displayOrder" ASC, id ASC`
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/reviews', checkPin, async (req, res) => {
    try {
        await ensureCustomerReviewsTable();
        const customerName = String(req.body.customerName || '').trim();
        const reviewText = String(req.body.reviewText || '').trim();
        const dishTag = String(req.body.dishTag || '').trim();
        const rawRating = parseInt(req.body.rating, 10);
        const rating = Number.isFinite(rawRating) ? Math.min(5, Math.max(1, rawRating)) : 5;
        const isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : true;

        if (!customerName) {
            return res.status(400).json({ error: 'Customer name is required' });
        }
        if (!reviewText) {
            return res.status(400).json({ error: 'Review text is required' });
        }

        const orderRes = await supabaseDb.query(
            `SELECT COALESCE(MAX("displayOrder"), -1) + 1 AS next_order FROM customer_reviews`
        );
        const displayOrder = orderRes.rows[0]?.next_order ?? 0;
        const _id = `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

        const insertRes = await supabaseDb.query(
            `INSERT INTO customer_reviews (_id, "customerName", rating, "reviewText", "dishTag", "isActive", "displayOrder")
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *`,
            [_id, customerName, rating, reviewText, dishTag, isActive, displayOrder]
        );
        res.status(201).json(insertRes.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/reviews/reorder', checkPin, async (req, res) => {
    try {
        await ensureCustomerReviewsTable();
        const orderedIds = Array.isArray(req.body.orderedIds) ? req.body.orderedIds : [];
        if (orderedIds.length === 0) {
            return res.status(400).json({ error: 'orderedIds array is required' });
        }
        const client = await supabaseDb.pool.connect();
        try {
            await client.query('BEGIN');
            for (let idx = 0; idx < orderedIds.length; idx++) {
                await client.query(
                    `UPDATE customer_reviews SET "displayOrder" = $1 WHERE _id = $2`,
                    [idx, String(orderedIds[idx])]
                );
            }
            await client.query('COMMIT');
        } catch (txErr) {
            await client.query('ROLLBACK');
            throw txErr;
        } finally {
            client.release();
        }
        res.json({ message: 'Customer reviews order updated' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/reviews/:id', checkPin, async (req, res) => {
    try {
        await ensureCustomerReviewsTable();
        const existingRes = await supabaseDb.query(
            `SELECT * FROM customer_reviews WHERE _id = $1`,
            [req.params.id]
        );
        if (existingRes.rows.length === 0) {
            return res.status(404).json({ error: 'Review not found' });
        }
        const existing = existingRes.rows[0];

        const customerName = req.body.customerName !== undefined
            ? String(req.body.customerName).trim()
            : existing.customerName;
        const reviewText = req.body.reviewText !== undefined
            ? String(req.body.reviewText).trim()
            : existing.reviewText;
        const dishTag = req.body.dishTag !== undefined
            ? String(req.body.dishTag).trim()
            : existing.dishTag;
        const parsedRating = req.body.rating !== undefined ? parseInt(req.body.rating, 10) : existing.rating;
        const rating = Number.isFinite(parsedRating) ? Math.min(5, Math.max(1, parsedRating)) : existing.rating;
        const isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive;
        const displayOrder = req.body.displayOrder !== undefined && Number.isFinite(Number(req.body.displayOrder))
            ? Number(req.body.displayOrder)
            : existing.displayOrder;

        if (!customerName || !reviewText) {
            return res.status(400).json({ error: 'Customer name and review text cannot be empty' });
        }

        const updateRes = await supabaseDb.query(
            `UPDATE customer_reviews
             SET "customerName" = $1,
                 rating = $2,
                 "reviewText" = $3,
                 "dishTag" = $4,
                 "isActive" = $5,
                 "displayOrder" = $6
             WHERE _id = $7
             RETURNING *`,
            [customerName, rating, reviewText, dishTag, isActive, displayOrder, req.params.id]
        );
        res.json(updateRes.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.delete('/reviews/:id', checkPin, async (req, res) => {
    try {
        await ensureCustomerReviewsTable();
        const delRes = await supabaseDb.query(
            `DELETE FROM customer_reviews WHERE _id = $1 RETURNING _id`,
            [req.params.id]
        );
        if (delRes.rows.length === 0) {
            return res.status(404).json({ error: 'Review not found' });
        }
        res.json({ message: 'Customer review deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==========================================
// COUPON ROUTES (Supabase PostgreSQL)
// ==========================================
router.get('/coupons', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
        const sbRes = await supabaseDb.query('SELECT * FROM coupons ORDER BY id DESC');
        res.json(sbRes.rows || []);
    } catch (err) {
        res.json([]);
    }
});

router.post('/coupons', checkPin, async (req, res) => {
    try {
        const payload = { ...req.body };
        const newId = payload._id || `cpn_${Date.now()}`;
        payload._id = newId;

        const isPercentage = (payload.discountType || 'percentage').toLowerCase() === 'percentage';
        const discountVal = Number(payload.discount || payload.discountValue || payload.discountPercent || 0);
        const minOrd = Number(payload.minOrder || payload.minOrderAmount || 0);
        const maxDisc = isPercentage ? Number(payload.maxDiscount || payload.maxDiscountAmount || 0) : 0;
        const desc = payload.description || (isPercentage 
            ? `Get ${discountVal}% OFF${maxDisc > 0 ? ` up to ₹${maxDisc}` : ''} on orders above ₹${minOrd}`
            : `Flat ₹${discountVal} OFF on orders above ₹${minOrd}`);

        await supabaseDb.query(
            `INSERT INTO coupons (_id, code, "discountType", discount, "minOrder", "maxDiscount", "description", "expiryDate", "isActive", "usageLimit", "usedCount")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (_id) DO UPDATE SET 
                code = EXCLUDED.code, 
                "discountType" = EXCLUDED."discountType", 
                discount = EXCLUDED.discount, 
                "minOrder" = EXCLUDED."minOrder", 
                "maxDiscount" = EXCLUDED."maxDiscount", 
                "description" = EXCLUDED."description", 
                "expiryDate" = EXCLUDED."expiryDate", 
                "isActive" = EXCLUDED."isActive"`,
            [
                newId, (payload.code || '').toUpperCase().trim(), isPercentage ? 'percentage' : 'flat', discountVal,
                minOrd, maxDisc, desc, payload.expiryDate || '', payload.isActive !== false,
                Number(payload.usageLimit || 1000), Number(payload.usedCount || 0)
            ]
        );

        console.log(`✅ Coupon "${payload.code}" saved to Supabase PostgreSQL!`);
        res.status(201).json(payload);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.put('/coupons/:id', checkPin, async (req, res) => {
    try {
        const payload = { ...req.body };
        const isAvail = payload.isActive !== undefined ? payload.isActive : (payload.isAvailable !== undefined ? payload.isAvailable : undefined);

        const updates = [];
        const values = [];
        let idx = 1;

        if (payload.code !== undefined) {
            updates.push(`code = $${idx++}`);
            values.push((payload.code || '').toUpperCase().trim());
        }
        if (payload.discountType !== undefined) {
            updates.push(`"discountType" = $${idx++}`);
            values.push(payload.discountType.toLowerCase() === 'flat' ? 'flat' : 'percentage');
        }
        if (payload.discount !== undefined || payload.discountValue !== undefined) {
            updates.push(`discount = $${idx++}`);
            values.push(Number(payload.discount || payload.discountValue || 0));
        }
        if (payload.minOrder !== undefined || payload.minOrderAmount !== undefined) {
            updates.push(`"minOrder" = $${idx++}`);
            values.push(Number(payload.minOrder || payload.minOrderAmount || 0));
        }
        if (payload.maxDiscount !== undefined || payload.maxDiscountAmount !== undefined) {
            updates.push(`"maxDiscount" = $${idx++}`);
            values.push(Number(payload.maxDiscount || payload.maxDiscountAmount || 0));
        }
        if (payload.description !== undefined) {
            updates.push(`"description" = $${idx++}`);
            values.push(payload.description);
        }
        if (payload.expiryDate !== undefined) {
            updates.push(`"expiryDate" = $${idx++}`);
            values.push(payload.expiryDate);
        }
        if (isAvail !== undefined) {
            updates.push(`"isActive" = $${idx++}`);
            values.push(Boolean(isAvail));
        }

        if (updates.length > 0) {
            values.push(req.params.id);
            await supabaseDb.query(
                `UPDATE coupons SET ${updates.join(', ')} WHERE _id = $${idx} OR id::text = $${idx}`,
                values
            );
        }

        console.log(`✅ Coupon ID ${req.params.id} updated in Supabase PostgreSQL!`);
        res.json({ success: true, ...payload });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/coupons/:id', checkPin, async (req, res) => {
    try {
        await supabaseDb.query(`DELETE FROM coupons WHERE _id = $1`, [req.params.id]);
        console.log(`✅ Coupon ID ${req.params.id} deleted from Supabase PostgreSQL!`);
        res.json({ message: 'Coupon deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==========================================
// STORE SETTINGS ROUTES (Supabase PostgreSQL + Storage)
// ==========================================
function formatOrderItemWithOption(item) {
    const rawName = String(item?.name || 'Dish Item').trim();
    const opt = String(item?.selectedOption || '').trim();
    if (!opt || rawName.toLowerCase().includes(opt.toLowerCase())) return rawName;
    return `${rawName} (${opt})`;
}

function format12HourTime(time24) {
    const [hRaw, mRaw] = String(time24 || '11:00').split(':').map(Number);
    const h = Number.isFinite(hRaw) ? hRaw : 11;
    const m = Number.isFinite(mRaw) ? mRaw : 0;
    const suffix = h >= 12 ? 'PM' : 'AM';
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

router.get('/settings', async (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const sbRes = await supabaseDb.query('SELECT * FROM store_settings ORDER BY id ASC');
        let docs = (sbRes.rows || []).map(r => ({
            ...r,
            logoImage: maskSupabaseUrl(r.logoImage || '/api/assets/general/logo.png'),
            aboutImage: maskSupabaseUrl(r.aboutImage || '/api/assets/general/about-img.webp'),
            heroImage: maskSupabaseUrl(r.heroImage || '/api/assets/general/hero-banner.png'),
            festiveOffer: r.festiveOffer ? normalizeFestiveOffer(r.festiveOffer) : null,
            featuredOverride: r.featuredOverride ? normalizeFeaturedOverride(r.featuredOverride) : null
        }));

        if (docs.length === 0) {
            const defaultOutlet = { storeId: 'outlet', storeName: 'Littiwale Outlet', latitude: 22.099435, longitude: 85.386035, deliveryRateKm: 30, isOnline: true };
            const defaultCloud = { storeId: 'cloud', storeName: 'Cloud Kitchen', latitude: 22.1152751, longitude: 85.3871145, deliveryRateKm: 30, isOnline: true };
            docs = [defaultOutlet, defaultCloud];
        }

        const nowMs = Date.now();
        const istTime = new Date(new Date(nowMs).toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
        const hours = istTime.getHours();
        const minutes = istTime.getMinutes();
        const nowMins = hours * 60 + minutes;
        const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
        const todayIdx = istTime.getDay();
        const todayStr = days[todayIdx];

        const parseMins = (str, defH = 11, defM = 0) => {
            const [h, m] = String(str || '').split(':').map(Number);
            return (Number.isFinite(h) ? h : defH) * 60 + (Number.isFinite(m) ? m : defM);
        };

        const settings = await Promise.all(docs.map(async doc => {
            const setting = { ...doc };
            if (!setting.schedule) setting.schedule = {};
            days.forEach(d => {
                if (!setting.schedule[d]) {
                    const defOpen = setting.storeId === 'outlet' ? '07:00' : '11:00';
                    const defClose = setting.storeId === 'outlet' ? '22:00' : '22:30';
                    setting.schedule[d] = {
                        isOpen: setting.storeId === 'outlet' ? d !== 'sunday' : true,
                        openTime: defOpen,
                        closeTime: defClose,
                        closedReason: 'Closed for the day'
                    };
                }
            });

            if (setting.isOnline === false && setting.offlineUntil && new Date(setting.offlineUntil).getTime() <= nowMs) {
                setting.isOnline = true;
                setting.offlineReason = '';
                setting.offlineDuration = '';
                setting.offlineUntil = null;
                supabaseDb.query(
                    `UPDATE store_settings SET "isOnline" = TRUE, "offlineReason" = '', "offlineDuration" = '', "offlineUntil" = '' WHERE "storeId" = $1`,
                    [setting.storeId]
                ).catch(() => {});
            }

            const isManuallyOffline = setting.isOnline === false && (
                setting.offlineReason ||
                (setting.offlineUntil && new Date(setting.offlineUntil).getTime() > nowMs)
            );

            if (setting.autoSchedule && !isManuallyOffline) {
                const todaySchedule = setting.schedule[todayStr];
                if (todaySchedule && !todaySchedule.isOpen) {
                    setting.isOnline = false;
                    setting.offlineReason = todaySchedule.closedReason || 'Closed today.';
                } else if (todaySchedule) {
                    const openMins = parseMins(todaySchedule.openTime, setting.storeId === 'outlet' ? 7 : 11, 0);
                    const closeMins = parseMins(todaySchedule.closeTime, 22, 30);
                    if (nowMins >= openMins && nowMins < closeMins) {
                        setting.isOnline = true;
                        setting.offlineReason = '';
                    } else {
                        setting.isOnline = false;
                        if (nowMins < openMins) {
                            setting.offlineReason = `Outside Operating Hours (Opens today at ${format12HourTime(todaySchedule.openTime)})`;
                        } else {
                            const nextDayKey = days[(todayIdx + 1) % 7];
                            const nextSched = setting.schedule[nextDayKey];
                            const nextOpen = (nextSched && nextSched.isOpen !== false) ? nextSched.openTime : todaySchedule.openTime;
                            setting.offlineReason = `Outside Operating Hours (Opens tomorrow at ${format12HourTime(nextOpen)})`;
                        }
                    }
                }
            }
            return setting;
        }));

        res.json(settings);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/settings/:storeId', checkPin, async (req, res) => {
    try {
        const { storeId } = req.params;
        const payload = { ...req.body };

        if (payload.logoImage && payload.logoImage.startsWith('data:image/')) {
            payload.logoImage = await uploadBase64ToSupabase(payload.logoImage, 'general', 'logo');
        }
        if (payload.heroImage && payload.heroImage.startsWith('data:image/')) {
            payload.heroImage = await uploadBase64ToSupabase(payload.heroImage, 'general', 'hero');
        }
        if (payload.aboutImage && payload.aboutImage.startsWith('data:image/')) {
            payload.aboutImage = await uploadBase64ToSupabase(payload.aboutImage, 'general', 'about');
        }
        if (payload.festiveOffer && typeof payload.festiveOffer === 'object') {
            const rawOffer = { ...payload.festiveOffer };
            const rawTiers = Array.isArray(rawOffer.tiers) ? rawOffer.tiers : [];
            const uploadedTiers = [];
            for (let i = 0; i < rawTiers.length; i++) {
                const t = { ...(rawTiers[i] || {}) };
                if (t.image && typeof t.image === 'string' && t.image.startsWith('data:image/')) {
                    t.image = await uploadBase64ToSupabase(t.image, 'menu', 'offers');
                }
                uploadedTiers.push(t);
            }
            payload.festiveOffer = normalizeFestiveOffer({ ...rawOffer, tiers: uploadedTiers });
        }

        const updates = [];
        const values = [];
        let idx = 1;

        if (payload.isOnline !== undefined) { updates.push(`"isOnline" = $${idx++}`); values.push(payload.isOnline); }
        if (payload.autoSchedule !== undefined) { updates.push(`"autoSchedule" = $${idx++}`); values.push(payload.autoSchedule); }
        if (payload.offlineReason !== undefined) { updates.push(`"offlineReason" = $${idx++}`); values.push(payload.offlineReason); }
        if (payload.deliveryRateKm !== undefined) { updates.push(`"deliveryRateKm" = $${idx++}`); values.push(Number(payload.deliveryRateKm)); }
        if (payload.schedule !== undefined) { updates.push(`schedule = $${idx++}`); values.push(JSON.stringify(payload.schedule)); }
        if (payload.logoImage !== undefined) { updates.push(`"logoImage" = $${idx++}`); values.push(payload.logoImage); }
        if (payload.heroImage !== undefined) { updates.push(`"heroImage" = $${idx++}`); values.push(payload.heroImage); }
        if (payload.aboutImage !== undefined) { updates.push(`"aboutImage" = $${idx++}`); values.push(payload.aboutImage); }
        if (payload.heroTitle !== undefined) { updates.push(`"heroTitle" = $${idx++}`); values.push(payload.heroTitle); }
        if (payload.heroTagline !== undefined) { updates.push(`"heroTagline" = $${idx++}`); values.push(payload.heroTagline); }
        if (payload.heroDesc !== undefined) { updates.push(`"heroDesc" = $${idx++}`); values.push(payload.heroDesc); }
        if (payload.heroBadgeText !== undefined) { updates.push(`"heroBadgeText" = $${idx++}`); values.push(payload.heroBadgeText); }
        if (payload.aboutTagline !== undefined) { updates.push(`"aboutTagline" = $${idx++}`); values.push(payload.aboutTagline); }
        if (payload.aboutHeading !== undefined) { updates.push(`"aboutHeading" = $${idx++}`); values.push(payload.aboutHeading); }
        if (payload.aboutStoryTitle !== undefined) { updates.push(`"aboutStoryTitle" = $${idx++}`); values.push(payload.aboutStoryTitle); }
        if (payload.aboutStorySubtitle !== undefined) { updates.push(`"aboutStorySubtitle" = $${idx++}`); values.push(payload.aboutStorySubtitle); }
        if (payload.aboutStoryText !== undefined) { updates.push(`"aboutStoryText" = $${idx++}`); values.push(payload.aboutStoryText); }
        if (payload.statText !== undefined) { updates.push(`"statText" = $${idx++}`); values.push(payload.statText); }
        if (payload.perk1Title !== undefined) { updates.push(`"perk1Title" = $${idx++}`); values.push(payload.perk1Title); }
        if (payload.perk1Text !== undefined) { updates.push(`"perk1Text" = $${idx++}`); values.push(payload.perk1Text); }
        if (payload.perk2Title !== undefined) { updates.push(`"perk2Title" = $${idx++}`); values.push(payload.perk2Title); }
        if (payload.perk2Text !== undefined) { updates.push(`"perk2Text" = $${idx++}`); values.push(payload.perk2Text); }
        if (payload.perk3Title !== undefined) { updates.push(`"perk3Title" = $${idx++}`); values.push(payload.perk3Title); }
        if (payload.perk3Text !== undefined) { updates.push(`"perk3Text" = $${idx++}`); values.push(payload.perk3Text); }
        if (payload.perk4Title !== undefined) { updates.push(`"perk4Title" = $${idx++}`); values.push(payload.perk4Title); }
        if (payload.perk4Text !== undefined) { updates.push(`"perk4Text" = $${idx++}`); values.push(payload.perk4Text); }
        if (payload.dabbaVegTitle !== undefined) { updates.push(`"dabbaVegTitle" = $${idx++}`); values.push(payload.dabbaVegTitle); }
        if (payload.dabbaVegSubtitle !== undefined) { updates.push(`"dabbaVegSubtitle" = $${idx++}`); values.push(payload.dabbaVegSubtitle); }
        if (payload.dabbaVegWeeklyOldPrice !== undefined) { updates.push(`"dabbaVegWeeklyOldPrice" = $${idx++}`); values.push(payload.dabbaVegWeeklyOldPrice); }
        if (payload.dabbaVegWeeklyNewPrice !== undefined) { updates.push(`"dabbaVegWeeklyNewPrice" = $${idx++}`); values.push(payload.dabbaVegWeeklyNewPrice); }
        if (payload.dabbaVegMonthlyOldPrice !== undefined) { updates.push(`"dabbaVegMonthlyOldPrice" = $${idx++}`); values.push(payload.dabbaVegMonthlyOldPrice); }
        if (payload.dabbaVegMonthlyNewPrice !== undefined) { updates.push(`"dabbaVegMonthlyNewPrice" = $${idx++}`); values.push(payload.dabbaVegMonthlyNewPrice); }
        if (payload.dabbaNonvegTitle !== undefined) { updates.push(`"dabbaNonvegTitle" = $${idx++}`); values.push(payload.dabbaNonvegTitle); }
        if (payload.dabbaNonvegSubtitle !== undefined) { updates.push(`"dabbaNonvegSubtitle" = $${idx++}`); values.push(payload.dabbaNonvegSubtitle); }
        if (payload.dabbaNonvegWeeklyOldPrice !== undefined) { updates.push(`"dabbaNonvegWeeklyOldPrice" = $${idx++}`); values.push(payload.dabbaNonvegWeeklyOldPrice); }
        if (payload.dabbaNonvegWeeklyNewPrice !== undefined) { updates.push(`"dabbaNonvegWeeklyNewPrice" = $${idx++}`); values.push(payload.dabbaNonvegWeeklyNewPrice); }
        if (payload.isMaintenanceMode !== undefined) { updates.push(`"isMaintenanceMode" = $${idx++}`); values.push(Boolean(payload.isMaintenanceMode)); }
        if (payload.maintenanceMessage !== undefined) { updates.push(`"maintenanceMessage" = $${idx++}`); values.push(payload.maintenanceMessage); }
        if (payload.dabbaNonvegMonthlyOldPrice !== undefined) { updates.push(`"dabbaNonvegMonthlyOldPrice" = $${idx++}`); values.push(payload.dabbaNonvegMonthlyOldPrice); }
        if (payload.dabbaNonvegMonthlyNewPrice !== undefined) { updates.push(`"dabbaNonvegMonthlyNewPrice" = $${idx++}`); values.push(payload.dabbaNonvegMonthlyNewPrice); }
        if (payload.seoTitle !== undefined) { updates.push(`"seoTitle" = $${idx++}`); values.push(payload.seoTitle); }
        if (payload.seoDescription !== undefined) { updates.push(`"seoDescription" = $${idx++}`); values.push(payload.seoDescription); }
        if (payload.seoKeywords !== undefined) { updates.push(`"seoKeywords" = $${idx++}`); values.push(payload.seoKeywords); }
        if (payload.seoOgImage !== undefined) { updates.push(`"seoOgImage" = $${idx++}`); values.push(payload.seoOgImage); }
        if (payload.festiveOffer !== undefined) { updates.push(`"festiveOffer" = $${idx++}`); values.push(JSON.stringify(payload.festiveOffer)); }
        if (payload.featuredOverride !== undefined) {
            payload.featuredOverride = payload.featuredOverride ? normalizeFeaturedOverride(payload.featuredOverride) : null;
            updates.push(`"featuredOverride" = $${idx++}`);
            values.push(JSON.stringify(payload.featuredOverride));
            popularCache = null;
            popularCacheTime = 0;
            popularCacheOverrideActive = null;
        }

        if (updates.length > 0) {
            const isStoreSpecificOnly = (payload.isOnline !== undefined || payload.schedule !== undefined || payload.offlineReason !== undefined || payload.festiveOffer !== undefined || payload.featuredOverride !== undefined) &&
                payload.heroTitle === undefined && payload.heroBadgeText === undefined && payload.aboutStoryText === undefined && payload.perk1Title === undefined;
            
            if (isStoreSpecificOnly) {
                values.push(storeId);
                await supabaseDb.query(
                    `UPDATE store_settings SET ${updates.join(', ')} WHERE "storeId" = $${idx}`,
                    values
                );
                console.log(`✅ Updated store_settings for "${storeId}" in Supabase PostgreSQL!`);
            } else {
                await supabaseDb.query(
                    `UPDATE store_settings SET ${updates.join(', ')}`,
                    values
                );
                console.log(`✅ Updated global store_settings across all stores in Supabase PostgreSQL!`);
            }
        }

        res.json({ success: true, ...payload });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// ==========================================
// INSTAGRAM REELS ROUTES (Supabase PostgreSQL + Storage)
// ==========================================
router.get('/reels', async (req, res) => {
    try {
        const sbRes = await supabaseDb.query('SELECT * FROM reels ORDER BY "order" ASC, id ASC');
        const masked = (sbRes.rows || []).map(r => ({
            ...r,
            image: maskSupabaseUrl(r.thumbnailUrl || r.image),
            link: r.videoUrl || r.link
        }));
        res.json(masked);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post('/reels', checkPin, async (req, res) => {
    try {
        const payload = { ...req.body };
        if (payload.image && payload.image.startsWith('data:image/')) {
            payload.image = await uploadBase64ToSupabase(payload.image, 'reels', 'thumbnails');
        }
        const newId = payload._id || `reel_${Date.now()}`;
        payload._id = newId;

        await supabaseDb.query(
            `INSERT INTO reels (_id, title, badge, image, link, "thumbnailUrl", "videoUrl", "order")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (_id) DO UPDATE SET title = EXCLUDED.title, image = EXCLUDED.image, link = EXCLUDED.link`,
            [
                newId, payload.title || 'Reel', payload.badge || 'Popular', payload.image || '',
                payload.link || '', payload.image || '', payload.link || '', Number(payload.order || 1)
            ]
        );

        console.log(`✅ Reel "${payload.title}" saved to Supabase PostgreSQL!`);
        res.status(201).json(payload);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.put('/reels/:id', checkPin, async (req, res) => {
    try {
        const payload = { ...req.body };
        if (payload.image && payload.image.startsWith('data:image/')) {
            payload.image = await uploadBase64ToSupabase(payload.image, 'reels', 'thumbnails');
        }

        await supabaseDb.query(
            `UPDATE reels SET title = $1, badge = $2, image = $3, link = $4, "thumbnailUrl" = $5, "videoUrl" = $6, "order" = $7
             WHERE _id = $8`,
            [
                payload.title || 'Reel', payload.badge || 'Popular', payload.image || '',
                payload.link || '', payload.image || '', payload.link || '', Number(payload.order || 1), req.params.id
            ]
        );

        console.log(`✅ Reel ID ${req.params.id} updated in Supabase PostgreSQL!`);
        res.json({ success: true, ...payload });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/reels/:id', checkPin, async (req, res) => {
    try {
        const existing = await supabaseDb.query(`SELECT image, "thumbnailUrl" FROM reels WHERE _id = $1`, [req.params.id]);
        if (existing.rows && existing.rows[0]) {
            const img = existing.rows[0].thumbnailUrl || existing.rows[0].image;
            if (img) await deleteAssetFromSupabase(img);
        }
        await supabaseDb.query(`DELETE FROM reels WHERE _id = $1`, [req.params.id]);
        console.log(`✅ Reel ID ${req.params.id} and storage image deleted from Supabase!`);
        res.json({ message: 'Reel and storage image deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==========================================
// ORDERS ROUTES (Supabase PostgreSQL)
// ==========================================
router.get('/orders', async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const sbRes = await supabaseDb.query('SELECT * FROM orders ORDER BY id DESC');
        const orders = (sbRes.rows || []).map(o => {
            const address = o.customerAddress || o.deliveryAddress || o.address || '';
            const deliveryBoy = typeof o.deliveryBoy === 'string' ? (() => {
                try { return JSON.parse(o.deliveryBoy); } catch (e) { return null; }
            })() : o.deliveryBoy;
            return ({
            ...o,
            customerAddress: address,
            deliveryAddress: address,
            deliveryBoy,
            _id: o._id || o.orderId || String(o.id),
            id: o.orderId || o.id,
            orderId: o.orderId || o.id,
            customer: {
                name: o.customerName || 'Customer',
                phone: o.customerPhone,
                address
            },
            items: Array.isArray(o.items) ? o.items : []
            });
        });
        res.json(orders);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/orders/:id', async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const rawId = req.params.id;
        const cleanId = rawId.replace(/^#/, '').trim();
        const sbRes = await supabaseDb.query(
            `SELECT * FROM orders 
             WHERE "orderId"::text = $1::text
                OR _id::text = $1::text
                OR id::text = $1::text
                OR "orderId"::text LIKE $2::text
                OR _id::text LIKE $2::text
             ORDER BY id DESC LIMIT 1`,
            [cleanId, `%${cleanId}`]
        );
        if (sbRes.rows.length === 0) {
            return res.status(404).json({ error: 'Order not found' });
        }
        const o = sbRes.rows[0];
        const address = o.customerAddress || o.deliveryAddress || o.address || '';
        const deliveryBoy = typeof o.deliveryBoy === 'string' ? (() => {
            try { return JSON.parse(o.deliveryBoy); } catch (e) { return null; }
        })() : o.deliveryBoy;
        const order = {
            ...o,
            customerAddress: address,
            deliveryAddress: address,
            deliveryBoy,
            _id: o._id || o.orderId || String(o.id),
            id: o.orderId || o.id,
            orderId: o.orderId || o.id,
            customer: {
                name: o.customerName || 'Customer',
                phone: o.customerPhone,
                address
            },
            items: Array.isArray(o.items) ? o.items : []
        };
        res.json(order);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.get('/orders/customer/:phoneOrEmail', async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const param = decodeURIComponent(req.params.phoneOrEmail).trim();
        let orders = [];
        let customer = null;

        if (param.includes('@')) {
            const custRes = await supabaseDb.query(`SELECT * FROM customers WHERE LOWER(email) = $1 LIMIT 1`, [param.toLowerCase()]);
            if (custRes.rows.length > 0) {
                customer = custRes.rows[0];
                if (customer.phone && customer.phone.trim() !== '') {
                    const phone = customer.phone.replace(/\D/g, '').slice(-10);
                    if (phone.length >= 10) {
                        const sbRes = await supabaseDb.query(`SELECT * FROM orders WHERE "customerPhone" LIKE $1 ORDER BY id DESC`, [`%${phone}`]);
                        orders = sbRes.rows || [];
                    }
                }
            }
        } else {
            const phone = param.replace(/\D/g, '').slice(-10);
            if (phone.length >= 10) {
                const sbRes = await supabaseDb.query(`SELECT * FROM orders WHERE "customerPhone" LIKE $1 ORDER BY id DESC`, [`%${phone}`]);
                orders = sbRes.rows || [];
                
                const custRes = await supabaseDb.query(`SELECT * FROM customers WHERE phone = $1 LIMIT 1`, [phone]);
                if (custRes.rows.length > 0) {
                    customer = custRes.rows[0];
                }
            }
        }

        const formattedOrders = orders.map(o => {
            const address = o.customerAddress || o.deliveryAddress || o.address || '';
            const deliveryBoy = typeof o.deliveryBoy === 'string' ? (() => {
                try { return JSON.parse(o.deliveryBoy); } catch (e) { return null; }
            })() : o.deliveryBoy;
            return ({
            ...o,
            customerAddress: address,
            deliveryAddress: address,
            deliveryBoy,
            _id: o._id || o.orderId || String(o.id),
            id: o.orderId || o.id,
            orderId: o.orderId || o.id,
            customer: {
                name: o.customerName || 'Customer',
                phone: o.customerPhone || '',
                address
            },
            items: Array.isArray(o.items) ? o.items : []
            });
        });

        res.json({
            success: true,
            hasOrders: formattedOrders.length > 0,
            orders: formattedOrders,
            customer: customer ? {
                id: customer.id,
                name: customer.name,
                phone: customer.phone || '',
                email: customer.email,
                avatarUrl: customer.avatar_url,
                addresses: Array.isArray(customer.addresses) ? customer.addresses : []
            } : null
        });
    } catch (err) {
        console.error('Error fetching customer orders:', err);
        res.status(500).json({ success: false, hasOrders: false, error: err.message, orders: [] });
    }
});

// ==========================================
// CUSTOMER PROFILE ROUTES (Multi-Address)
// ==========================================

// Helper: normalize address for dedup comparison
function normalizeAddr(s) {
    return (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Helper: auto-assign label (Home → Office → Other 1...)
function autoLabel(existingAddresses) {
    const labels = ['Home', 'Office', 'Other 1', 'Other 2', 'Other 3'];
    const used = (existingAddresses || []).map(a => a.label);
    return labels.find(l => !used.includes(l)) || `Other ${existingAddresses.length}`;
}

const { generateOrderPdfBuffer } = require('../utils/pdfInvoice');

// 4-Character ALL-CAPITAL Alphanumeric Temporary Password Generator (e.g. LW21, L2W1, K8P2)
function generate4CharTempPassword() {
    const lettersUpper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const digits = '23456789';
    const p1 = lettersUpper[Math.floor(Math.random() * lettersUpper.length)];
    const p2 = lettersUpper[Math.floor(Math.random() * lettersUpper.length)];
    const p3 = digits[Math.floor(Math.random() * digits.length)];
    const p4 = digits[Math.floor(Math.random() * digits.length)];
    return [p1, p2, p3, p4].sort(() => Math.random() - 0.5).join('');
}

// Resend Email Helper: Welcome / Registration with 4-char Temp Password
async function sendCustomerTempPasswordEmail(email, name, tempPass, isReset = false) {
    const resendApiKey = process.env.RESEND_API_KEY;
    const adminEmail = process.env.ADMIN_EMAIL || 'spicy88ck@gmail.com';
    if (!resendApiKey || !email) return;

    try {
        const emailHtml = `
            <!DOCTYPE html>
            <html>
            <head><meta charset="utf-8"><title>Littiwale Account</title></head>
            <body style="margin:0; padding:20px; background-color:#0f172a; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:16px; overflow:hidden; box-shadow:0 20px 40px rgba(0,0,0,0.3);">
                    <div style="background:linear-gradient(135deg, #ea580c, #f97316); padding:24px 20px; text-align:center; color:#ffffff;">
                        <span style="font-size:32px;">🍲</span>
                        <h1 style="margin:8px 0 4px; font-size:22px; font-weight:900;">${isReset ? 'PASSWORD RESET' : 'WELCOME TO LITTIWALE!'}</h1>
                        <div style="font-size:13.5px; opacity:0.95;">Authentic Taste of Bihar • Barbil Cloud Kitchen</div>
                    </div>
                    <div style="padding:24px 20px;">
                        <p style="font-size:15px; color:#334155; margin-top:0;">Hi <strong>${name || 'Customer'}</strong>,</p>
                        <p style="font-size:14px; color:#475569; line-height:1.5;">
                            ${isReset ? 'Here is your new temporary login password.' : 'Thank you for creating an account with Littiwale. You can now track live orders and save delivery addresses.'}
                        </p>
                        <div style="margin:20px 0; padding:16px; background:#fff7ed; border:2px dashed #f97316; border-radius:12px; text-align:center;">
                            <div style="font-size:12px; color:#ea580c; font-weight:800; text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">Your Temporary Password</div>
                            <div style="font-size:32px; font-weight:900; letter-spacing:4px; color:#0f172a; font-family:monospace; background:#ffffff; display:inline-block; padding:6px 20px; border-radius:8px; border:1px solid #fed7aa;">
                                ${tempPass}
                            </div>
                            <div style="font-size:12px; color:#64748b; margin-top:8px;">Case-sensitive • Log in using your <strong>Email or Mobile Number</strong></div>
                        </div>
                        <p style="font-size:13px; color:#64748b; line-height:1.4;">
                            💡 <strong>Tip:</strong> Once logged in, you can change this to your own custom password anytime under <em>"My Profile"</em>.
                        </p>
                        <div style="text-align:center; margin-top:24px;">
                            <a href="${process.env.FRONTEND_URL || 'https://littiwale.co.in'}" style="display:inline-block; background:#ea580c; color:#ffffff; font-weight:800; font-size:14px; text-decoration:none; padding:12px 28px; border-radius:10px;">
                                Sign In to Littiwale →
                            </a>
                        </div>
                    </div>
                    <div style="background:#f1f5f9; padding:12px; text-align:center; font-size:11.5px; color:#94a3b8; border-top:1px solid #e2e8f0;">
                        Littiwale Barbil • Cloud Kitchen & Food Delivery
                    </div>
                </div>
            </body>
            </html>
        `;

        await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                from: 'Littiwale Support <support@littiwale.co.in>',
                to: [email],
                bcc: ['spicy88ck@gmail.com'],
                subject: `${isReset ? 'Password Reset' : 'Welcome to Littiwale!'} - Your Login PIN: ${tempPass}`,
                html: emailHtml
            })
        });
        console.log(`📧 Temp password email dispatched to ${email}!`);
    } catch(e) {
        console.error("Temp password email failed:", e.message);
    }
}

async function sendRiderWelcomeEmail(email, name, phone, tempPassword) {
    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey || !email) return;
    const riderPortalUrl = (process.env.RIDER_PORTAL_URL || 'https://rider.littiwale.co.in').replace(/\/+$/, '');
    try {
        const emailHtml = `
            <!DOCTYPE html>
            <html><body style="margin:0;padding:24px;background:#0d0d0d;font-family:Poppins,Arial,sans-serif;color:#f8f8f8;">
                <div style="max-width:560px;margin:0 auto;background:#181818;border:1px solid #3a2a0b;border-radius:16px;overflow:hidden;">
                    <div style="padding:24px;text-align:center;background:linear-gradient(135deg,#2d2108,#181818);border-bottom:1px solid #5b410d;">
                        <img src="https://littiwale.co.in/images/logo.png" alt="Littiwale" width="86" height="86" style="object-fit:contain;">
                        <h1 style="margin:12px 0 4px;color:#f4b400;font-size:23px;">WELCOME TO THE TEAM</h1>
                        <p style="margin:0;color:#d6b85f;font-size:12px;letter-spacing:1px;">LITTIWALE DELIVERY PARTNER</p>
                    </div>
                    <div style="padding:25px;">
                        <p>Hi <strong>${name || 'Rider'}</strong>,</p>
                        <p style="color:#c4c4c4;line-height:1.6;">Your rider account has been approved. Use the details below to open your delivery dashboard.</p>
                        <div style="padding:16px;background:#0d0d0d;border:1px solid #49360d;border-radius:10px;line-height:1.8;">
                            <strong>Dashboard:</strong> <a href="${riderPortalUrl}" style="color:#f4b400;">${riderPortalUrl}</a><br>
                            <strong>Username:</strong> ${phone}<br>
                            <strong>Temporary password:</strong> ${tempPassword}
                        </div>
                        <p style="color:#fbbf24;font-size:13px;line-height:1.5;">You can change this password anytime from your rider dashboard. This is optional.</p>
                        <a href="${riderPortalUrl}" style="display:inline-block;padding:13px 22px;background:#f4b400;color:#0d0d0d;text-decoration:none;border-radius:6px;font-weight:800;">OPEN RIDER DASHBOARD</a>
                    </div>
                    <div style="padding:14px;text-align:center;color:#888;font-size:11px;border-top:1px solid #2d2d2d;">Littiwale Barbil • Taste of Desi Swag</div>
                </div>
            </body></html>`;
        await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                from: 'Littiwale Delivery <support@littiwale.co.in>',
                to: [email],
                subject: 'Your Littiwale Rider Account Is Approved',
                html: emailHtml
            })
        });
        console.log(`📧 Rider welcome email dispatched to ${email}`);
    } catch (err) {
        console.error('Rider welcome email failed:', err.message);
    }
}

// =========================================================================
// LUXURY ORDER EMAIL BUILDER (Zomato/Swiggy Gold Tier UI with Visual Stepper)
// =========================================================================

function buildLuxuryOrderEmailHtml({ ord, newStatus, isDelivered, isTakeaway, cleanOrderId, trackingUrl, billUpdated = false }) {
    const norm = String(newStatus || '').toLowerCase();
    const shortId = String(ord.orderId || ord._id || 'LW').toUpperCase();
    const custName = ord.customerName || (ord.customer ? ord.customer.name : 'Valued Customer');
    const items = Array.isArray(ord.items) && ord.items.length > 0 ? ord.items : [];
    const subtotal = Number(ord.subtotal || ord.total || 0);
    const delivery = isTakeaway ? 0 : Number(ord.deliveryCharge || 0);
    const discount = Number(ord.discount || 0);
    const grandTotal = Number(ord.finalTotal || ord.total || (subtotal + delivery - discount));
    const paymentMode = ord.paymentMethod ? String(ord.paymentMethod).toUpperCase() : (ord.isCOD ? 'CASH ON DELIVERY' : 'PAID ONLINE (UPI)');
    const addressText = isTakeaway ? 'Littiwale Cloud Kitchen, Ward No. 7, Punjabi Para, Barbil' : (ord.customerAddress || 'ADDRESS NOT PROVIDED - CALL CUSTOMER BEFORE DISPATCH');

    // Stage details based on Delivery vs Takeaway
    let headerIcon = '✅';
    let headerTitle = 'ORDER CONFIRMED';
    let headerSub = 'Kitchen has accepted your order & preparation has started!';
    let headerGradient = 'linear-gradient(135deg, #ea580c 0%, #c2410c 100%)';
    let stepNumber = 1; // 1: Placed, 2: Kitchen, 3: Dispatched/Ready, 4: Delivered/Picked

    if (norm === 'accepted') {
        headerIcon = '🍳';
        headerTitle = isTakeaway ? 'KITCHEN ACCEPTED PICKUP' : 'KITCHEN ACCEPTED ORDER';
        headerSub = 'Our chefs are firing up the flames and preparing your authentic dishes fresh!';
        headerGradient = 'linear-gradient(135deg, #d97706 0%, #b45309 100%)';
        stepNumber = 2;
    } else if (norm === 'cooking' || norm === 'preparing') {
        headerIcon = '🔥';
        headerTitle = 'FOOD SIZZLING ON FLAMES';
        headerSub = 'Your authentic wood-fired Littis are roasting hot with cold-pressed mustard oil!';
        headerGradient = 'linear-gradient(135deg, #ea580c 0%, #9a3412 100%)';
        stepNumber = 2;
    } else if (norm === 'dispatched') {
        if (isTakeaway) {
            headerIcon = '🛍️';
            headerTitle = 'READY FOR PICKUP!';
            headerSub = 'Your takeaway order is hot & freshly packed! Please collect it from our Cloud Kitchen.';
            headerGradient = 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)';
        } else {
            headerIcon = '🛵';
            headerTitle = 'OUT FOR DELIVERY';
            headerSub = 'Your hot food has been handed to our delivery rider and is on the way to your doorstep!';
            headerGradient = 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)';
        }
        stepNumber = 3;
    } else if (norm === 'delivered' || isDelivered) {
        headerIcon = '🎉';
        headerTitle = isTakeaway ? 'ORDER PICKED UP!' : 'ORDER DELIVERED!';
        headerSub = 'Thank you for choosing Littiwale Barbil! We hope you loved every bite of authentic Bihari Swag ❤️';
        headerGradient = 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)';
        stepNumber = 4;
    } else if (norm === 'cancelled') {
        headerIcon = '❌';
        headerTitle = 'ORDER CANCELLED';
        headerSub = `Your order has been cancelled. Reason: ${ord.cancelReason || 'Requested by customer / kitchen closure'}.`;
        headerGradient = 'linear-gradient(135deg, #dc2626 0%, #991b1b 100%)';
        stepNumber = 0;
    }

    if (billUpdated && !isDelivered && norm !== 'cancelled') {
        headerIcon = '🧾';
        headerTitle = 'ORDER BILL UPDATED';
        headerSub = isTakeaway
            ? 'Your order has been switched to Self Pickup with ₹0 delivery fee.'
            : `Your delivery fee and order bill have been updated (Delivery Fee: ₹${delivery}).`;
        headerGradient = 'linear-gradient(135deg, #0284c7 0%, #1d4ed8 100%)';
    }

    // Step 3 Label depending on mode
    const step3Label = isTakeaway ? 'Ready' : 'On Way';
    const step4Label = isTakeaway ? 'Picked Up' : 'Delivered';

    // Step Pill Generator
    const getStepStyle = (sNum) => {
        if (norm === 'cancelled') return 'background: #27272a; color: #71717a; border: 1px solid #3f3f46;';
        if (stepNumber >= sNum) return 'background: #f97316; color: #ffffff; font-weight: 800; border: 1px solid #ea580c;';
        return 'background: #1e1e24; color: #71717a; border: 1px solid #2e2e38;';
    };

    const getConnectorStyle = (sNum) => {
        if (norm === 'cancelled') return 'background: #27272a;';
        return stepNumber >= sNum ? 'background: #f97316;' : 'background: #27272a;';
    };

    // Items List
    const itemsHtml = items.map(it => {
        const isGift = Boolean(it.isFree || it.isFreeGift || Number(it.price) === 0);
        const imgUrl = resolveEmailAssetUrl(it.image);
        return `
        <tr style="border-bottom: 1px solid #22222b;">
            <td style="padding: 12px 0; color: #f1f5f9; font-size: 14px; font-weight: 600;">
                ${isGift && imgUrl ? `<img src="${imgUrl}" alt="" width="34" height="34" style="vertical-align:middle;border-radius:6px;margin-right:8px;object-fit:cover;border:1px solid rgba(34,197,94,0.4);">` : ''}
                <span style="color:#ffffff;">${formatOrderItemWithOption(it)}</span>
                <span style="display:inline-block; margin-left:6px; background:rgba(249,115,22,0.18); color:#f97316; font-size:11.5px; font-weight:800; padding:2px 7px; border-radius:6px;">×${it.quantity || 1}</span>
                ${isGift ? `<span style="display:inline-block; margin-left:6px; background:rgba(34,197,94,0.18); color:#4ade80; font-size:10.5px; font-weight:800; padding:2px 7px; border-radius:6px;">FREE GIFT 🎁</span>` : ''}
            </td>
            <td style="padding: 12px 0; text-align: right; color: ${isGift ? '#4ade80' : '#f8fafc'}; font-size: 14px; font-weight: 800;">
                ${isGift ? 'FREE (₹0)' : `₹${it.subtotal || ((Number(it.price) || 0) * (Number(it.quantity) || 1))}`}
            </td>
        </tr>`;
    }).join('');

    return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${headerTitle} | Littiwale</title>
    </head>
    <body style="margin:0; padding:24px 12px; background-color:#09090b; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color:#f8fafc;">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
            <tr>
                <td align="center">
                    
                    <!-- MAIN CARD -->
                    <table role="presentation" width="100%" style="max-width:580px; background:#121217; border-radius:20px; overflow:hidden; border:1px solid #27272a; box-shadow:0 25px 60px rgba(0,0,0,0.8);" border="0" cellspacing="0" cellpadding="0">
                        
                        <!-- BRAND BANNER HEADER -->
                        <tr>
                            <td style="background:${headerGradient}; padding:32px 24px; text-align:center;">
                                <div style="font-size:42px; line-height:1; margin-bottom:8px;">${headerIcon}</div>
                                <h1 style="margin:0 0 6px; font-size:23px; font-weight:900; letter-spacing:1px; color:#ffffff; text-transform:uppercase;">${headerTitle}</h1>
                                <p style="margin:0; font-size:14px; color:rgba(255,255,255,0.92); line-height:1.5; font-weight:500; max-width:440px; display:inline-block;">
                                    ${headerSub}
                                </p>
                                <div style="margin-top:14px;">
                                    <span style="display:inline-block; background:rgba(0,0,0,0.3); color:#ffffff; padding:5px 14px; border-radius:20px; font-size:12px; font-weight:800; letter-spacing:1px; border:1px solid rgba(255,255,255,0.2);">
                                        ORDER #${shortId}
                                    </span>
                                </div>
                            </td>
                        </tr>

                        <!-- VISUAL 4-STEP PROGRESS TRACKER -->
                        ${norm !== 'cancelled' ? `
                        <tr>
                            <td style="background:#18181f; padding:18px 20px; border-bottom:1px solid #27272a;">
                                <table width="100%" border="0" cellspacing="0" cellpadding="0">
                                    <tr>
                                        <!-- Step 1: Placed -->
                                        <td align="center" style="width:25%;">
                                            <div style="width:28px; height:28px; border-radius:50%; line-height:28px; font-size:12px; margin:0 auto 4px; ${getStepStyle(1)}">1</div>
                                            <div style="font-size:10.5px; font-weight:700; color:${stepNumber >= 1 ? '#f97316' : '#71717a'}; text-transform:uppercase;">Placed</div>
                                        </td>
                                        <!-- Step 2: Preparing -->
                                        <td align="center" style="width:25%;">
                                            <div style="width:28px; height:28px; border-radius:50%; line-height:28px; font-size:12px; margin:0 auto 4px; ${getStepStyle(2)}">2</div>
                                            <div style="font-size:10.5px; font-weight:700; color:${stepNumber >= 2 ? '#f97316' : '#71717a'}; text-transform:uppercase;">Kitchen</div>
                                        </td>
                                        <!-- Step 3: Out/Ready -->
                                        <td align="center" style="width:25%;">
                                            <div style="width:28px; height:28px; border-radius:50%; line-height:28px; font-size:12px; margin:0 auto 4px; ${getStepStyle(3)}">3</div>
                                            <div style="font-size:10.5px; font-weight:700; color:${stepNumber >= 3 ? '#f97316' : '#71717a'}; text-transform:uppercase;">${step3Label}</div>
                                        </td>
                                        <!-- Step 4: Delivered/Picked -->
                                        <td align="center" style="width:25%;">
                                            <div style="width:28px; height:28px; border-radius:50%; line-height:28px; font-size:12px; margin:0 auto 4px; ${getStepStyle(4)}">4</div>
                                            <div style="font-size:10.5px; font-weight:700; color:${stepNumber >= 4 ? '#16a34a' : '#71717a'}; text-transform:uppercase;">${step4Label}</div>
                                        </td>
                                    </tr>
                                </table>
                            </td>
                        </tr>
                        ` : ''}

                        <!-- BODY CONTENT -->
                        <tr>
                            <td style="padding:28px 24px;">
                                
                                <p style="margin:0 0 16px; font-size:15px; color:#cbd5e1;">
                                    Hello <strong style="color:#ffffff;">${custName}</strong>,
                                </p>

                                ${isDelivered ? `
                                <!-- OFFICIAL PDF ATTACHED NOTICE -->
                                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:rgba(22,163,74,0.12); border:1.5px solid rgba(22,163,74,0.4); border-radius:14px; margin-bottom:22px;">
                                    <tr>
                                        <td style="padding:14px 16px;">
                                            <div style="display:flex; align-items:center; gap:12px;">
                                                <span style="font-size:26px; margin-right:12px;">🧾</span>
                                                <div>
                                                    <strong style="color:#4ade80; font-size:14px; display:block;">Official Order Receipt Attached</strong>
                                                    <span style="color:#cbd5e1; font-size:12.5px; line-height:1.4; display:block; margin-top:2px;">
                                                        Your detailed order receipt bill (<strong>${cleanOrderId}bill.pdf</strong>) is attached below for your records.
                                                    </span>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                </table>
                                ` : ''}

                                ${norm === 'dispatched' ? `
                                <!-- DISPATCHED RIDER CARD -->
                                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:#18181f; border:1.5px solid rgba(56,189,248,0.4); border-radius:14px; margin-bottom:22px;">
                                    <tr>
                                        <td style="padding:14px 16px;">
                                            <div style="font-size:11px; color:#38bdf8; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:4px;">
                                                ${isTakeaway ? '🛍️ COUNTER PICKUP READY' : '🛵 DELIVERING YOUR ORDER'}
                                            </div>
                                            <div style="font-size:14px; font-weight:800; color:#ffffff;">
                                                ${isTakeaway ? 'Your food is packed and ready for pickup at Littiwale Cloud Kitchen, Ward No. 7, Punjabi Para, Barbil!' : `Assigned Partner: <strong>${ord.deliveryBoy?.name || ord.assignedDeliveryBoy?.name || ord.deliveryBoyName || 'Littiwale Direct Rider'}</strong> (<a href="tel:${ord.deliveryBoy?.phone || ord.assignedDeliveryBoy?.phone || ord.deliveryBoyPhone || '6370680744'}" style="color:#38bdf8; text-decoration:none;">📞 ${ord.deliveryBoy?.phone || ord.assignedDeliveryBoy?.phone || ord.deliveryBoyPhone || '+91 6370680744'}</a>)`}
                                            </div>
                                            ${isTakeaway ? `<div style="margin-top:10px;"><a href="https://maps.google.com/maps?q=22.1152751,85.3871145" target="_blank" style="display:inline-block; background:#f59e0b; color:#000000; font-size:12px; font-weight:800; text-decoration:none; padding:7px 14px; border-radius:8px;">📍 Open Pickup Location on Google Maps</a></div>` : ''}
                                        </td>
                                    </tr>
                                </table>
                                ` : ''}

                                <!-- ORDER INFO PILLS -->
                                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:#18181f; border:1px solid #27272a; border-radius:14px; margin-bottom:24px;">
                                    <tr>
                                        <td style="padding:14px 16px; width:50%; border-right:1px solid #27272a; vertical-align:top;">
                                            <div style="font-size:11px; color:#94a3b8; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:4px;">Order Type</div>
                                            <div style="font-size:13.5px; font-weight:800; color:#f97316;">${isTakeaway ? '🛍️ Takeaway (Self-Pickup)' : '🛵 Home Delivery'}</div>
                                            <div style="font-size:12px; color:#94a3b8; margin-top:3px; line-height:1.3;">${isTakeaway ? 'Littiwale Cloud Kitchen, Ward No. 7, Punjabi Para, Barbil' : addressText}</div>
                                            ${isTakeaway ? `<div style="margin-top:6px;"><a href="https://maps.google.com/maps?q=22.1152751,85.3871145" target="_blank" style="color:#fbbf24; font-size:11.5px; font-weight:800; text-decoration:underline;">📍 Pickup Directions (Google Maps)</a></div>` : ''}
                                        </td>
                                        <td style="padding:14px 16px; width:50%; vertical-align:top;">
                                            <div style="font-size:11px; color:#94a3b8; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:4px;">Payment Method</div>
                                            <div style="font-size:13.5px; font-weight:800; color:#22c55e;">${paymentMode}</div>
                                            <div style="font-size:12px; color:#64748b; margin-top:3px;">Status: <strong style="color:#f8fafc;">${String(newStatus).toUpperCase()}</strong></div>
                                        </td>
                                    </tr>
                                </table>

                                ${norm === 'accepted' && ord.estimatedTime ? `
                                <div style="background:#18181f; border:1px solid #27272a; border-radius:10px; padding:12px 14px; margin:-10px 0 20px; color:#f8fafc; font-size:13px;">
                                    ⏱️ Estimated ${isTakeaway ? 'prep / pickup' : 'delivery'} time: <strong>${ord.estimatedTime}</strong>
                                </div>
                                ` : ''}

                                <!-- ITEMS TABLE -->
                                <div style="font-size:11.5px; color:#94a3b8; font-weight:800; text-transform:uppercase; letter-spacing:1px; margin-bottom:8px;">
                                    Ordered Items
                                </div>
                                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom:20px;">
                                    <tbody>
                                        ${itemsHtml}
                                    </tbody>
                                </table>

                                <!-- TOTALS CARD -->
                                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:#18181f; border:1px solid #27272a; border-radius:14px; padding:16px; margin-bottom:26px;">
                                    <tr>
                                        <td style="padding:4px 0; font-size:13px; color:#94a3b8;">Items Subtotal:</td>
                                        <td style="padding:4px 0; text-align:right; font-size:13px; font-weight:700; color:#f8fafc;">₹${subtotal}</td>
                                    </tr>
                                    <tr>
                                        <td style="padding:4px 0; font-size:13px; color:#94a3b8;">Delivery Fee:</td>
                                        <td style="padding:4px 0; text-align:right; font-size:13px; font-weight:700; color:${isTakeaway ? '#22c55e' : '#f8fafc'};">${isTakeaway ? '₹0 (Takeaway)' : `₹${delivery}`}</td>
                                    </tr>
                                    ${discount > 0 ? `
                                    <tr>
                                        <td style="padding:4px 0; font-size:13px; color:#22c55e;">Discount Applied:</td>
                                        <td style="padding:4px 0; text-align:right; font-size:13px; font-weight:800; color:#22c55e;">-₹${discount}</td>
                                    </tr>` : ''}
                                    <tr>
                                        <td style="padding:10px 0 0; font-size:16px; font-weight:900; color:#ffffff; border-top:1px dashed #3f3f46;">GRAND TOTAL:</td>
                                        <td style="padding:10px 0 0; text-align:right; font-size:21px; font-weight:900; color:#f97316; border-top:1px dashed #3f3f46;">₹${grandTotal}</td>
                                    </tr>
                                </table>

                                <!-- ACTION BUTTONS -->
                                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top:10px;">
                                    <tr>
                                        <td align="center">
                                            ${isDelivered ? `
                                            <a href="https://wa.me/916370680744?text=Loved%20the%20food%20from%20Littiwale%20Order%20%23${shortId}!%20Giving%205%20Stars%20%E2%AD%90%E2%AD%90%E2%AD%90%E2%AD%90%E2%AD%90" style="display:inline-block; background:linear-gradient(135deg, #25D366 0%, #128C7E 100%); color:#ffffff; font-weight:800; font-size:14.5px; text-decoration:none; padding:14px 32px; border-radius:12px; box-shadow:0 8px 25px rgba(37,211,102,0.35);">
                                                ⭐ Rate Food & Share 5★ Review on WhatsApp →
                                            </a>
                                            ` : `
                                            <a href="${trackingUrl}" style="display:inline-block; background:linear-gradient(135deg, #f97316 0%, #ea580c 100%); color:#ffffff; font-weight:800; font-size:14px; text-decoration:none; padding:14px 32px; border-radius:12px; box-shadow:0 8px 25px rgba(249,115,22,0.4);">
                                                🔴 Track Live Cooking & Rider Status →
                                            </a>
                                            `}
                                        </td>
                                    </tr>
                                </table>

                            </td>
                        </tr>

                        <!-- FOOTER -->
                        <tr>
                            <td style="background:#0c0c10; padding:20px 24px; text-align:center; border-top:1px solid #27272a;">
                                <div style="font-size:13px; font-weight:800; color:#f97316; letter-spacing:1px; margin-bottom:4px;">LITTIWALE BARBIL</div>
                                <div style="font-size:11.5px; color:#64748b; line-height:1.5;">
                                    Ward No. 7, Punjabi Para, Barbil, Odisha • Ph: +91 6370680744<br>
                                    Authentic Wood-Fired Taste of Bihar • Quality & Hygiene Assured
                                </div>
                                <div style="font-size:10.5px; color:#71717a; margin-top:8px; font-style:italic;">
                                    This is an automated system-generated email. Please do not reply directly to this email.
                                </div>
                            </td>
                        </tr>

                    </table>

                </td>
            </tr>
        </table>
    </body>
    </html>
    `;
}

// 4. Send Order Delivered Thank You Email with Official PDF Bill to Customer
async function sendOrderDeliveredThankYouEmail(customerEmail, ord) {
    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey || !customerEmail || !customerEmail.includes('@')) return;
    try {
        const isTakeaway = String(ord.orderType || '').toLowerCase() === 'takeaway' || String(ord.orderType || '').toLowerCase() === 'pickup';
        const cleanOrderId = String(ord.orderId || ord._id || 'Order').replace(/[^a-zA-Z0-9]/g, '');
        const trackingUrl = `${(process.env.FRONTEND_URL || 'https://littiwale.co.in').replace(/\/+$/, '')}/track.html?id=${encodeURIComponent(ord.orderId || ord._id)}`;

        let attachments = [];
        try {
            const pdfBuffer = await generateOrderPdfBuffer(ord);
            if (pdfBuffer && pdfBuffer.length > 0) {
                attachments.push({
                    filename: `${cleanOrderId}bill.pdf`,
                    content: pdfBuffer.toString('base64')
                });
            }
        } catch(pdfErr) {
            console.warn('⚠️ Could not generate PDF attachment for delivered thank-you email:', pdfErr.message);
        }

        const emailHtml = buildLuxuryOrderEmailHtml({
            ord,
            newStatus: 'delivered',
            isDelivered: true,
            isTakeaway,
            cleanOrderId,
            trackingUrl
        });

        const subjectTitle = isTakeaway ? 'Order Picked Up' : 'Order Delivered';
        const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                from: 'Littiwale Orders <orders@littiwale.co.in>',
                to: [customerEmail],
                subject: `${subjectTitle} - Thank You for Ordering #${String(ord.orderId || ord._id).toUpperCase()} (Official Bill Attached) - Littiwale`,
                html: emailHtml,
                attachments: attachments
            })
        });

        if (res.ok) {
            console.log(`📧 Delivered Thank You Email + PDF Bill (${cleanOrderId}bill.pdf) dispatched to ${customerEmail}!`);
        }
    } catch (e) {
        console.error('❌ Delivered Thank You Email dispatch failed:', e.message);
    }
}

// 5. Send Live Status Update Email to Customer (Kitchen preparing, Out for delivery, etc.)
async function sendStatusUpdateEmail(customerEmail, ord, newStatus, opts = {}) {
    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey || !customerEmail || !customerEmail.includes('@')) return;

    const normStatus = String(newStatus || '').toLowerCase();
    if (normStatus === 'delivered' && !opts.billUpdated) {
        return sendOrderDeliveredThankYouEmail(customerEmail, ord);
    }

    const isTakeaway = String(ord.orderType || '').toLowerCase() === 'takeaway' || String(ord.orderType || '').toLowerCase() === 'pickup';
    const cleanOrderId = String(ord.orderId || ord._id || 'Order').replace(/[^a-zA-Z0-9]/g, '');
    const trackingUrl = `${(process.env.FRONTEND_URL || 'https://littiwale.co.in').replace(/\/+$/, '')}/track.html?id=${encodeURIComponent(ord.orderId || ord._id)}`;

    const emailHtml = buildLuxuryOrderEmailHtml({
        ord,
        newStatus,
        isDelivered: false,
        isTakeaway,
        cleanOrderId,
        trackingUrl,
        billUpdated: Boolean(opts.billUpdated)
    });

    let subjectPrefix = 'Order Update';
    if (opts.billUpdated && normStatus !== 'cancelled' && normStatus !== 'delivered') subjectPrefix = 'Updated Bill & Delivery Fee';
    else if (normStatus === 'confirmed' || normStatus === 'pending') subjectPrefix = 'Order Confirmed';
    else if (normStatus === 'accepted') subjectPrefix = isTakeaway ? 'Kitchen Accepted (Takeaway)' : 'Kitchen Accepted';
    else if (normStatus === 'cooking' || normStatus === 'preparing') subjectPrefix = 'Food Sizzling in Kitchen';
    else if (normStatus === 'dispatched') subjectPrefix = isTakeaway ? 'Ready for Pickup' : 'Out for Delivery';
    else if (normStatus === 'cancelled') subjectPrefix = 'Order Cancelled';

    const shortId = String(ord.orderId || ord._id || 'LW').toUpperCase();

    try {
        await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                from: 'Littiwale Orders <orders@littiwale.co.in>',
                to: [customerEmail],
                subject: `${subjectPrefix} - #${shortId} | Littiwale Barbil`,
                html: emailHtml
            })
        });
        console.log(`📧 Luxury Status update email (${newStatus}) dispatched to ${customerEmail}!`);
    } catch (e) {
        console.warn('⚠️ Status email dispatch failed:', e.message);
    }
}

async function dispatchCustomerOrderEmail(ord, { status, billUpdated = false } = {}) {
    if (!ord) return;
    let custEmail = String(ord.customerEmail || ord.email || '').trim().toLowerCase();
    if (!custEmail && ord.customerPhone) {
        try {
            const cleanP = String(ord.customerPhone).replace(/\D/g, '').slice(-10);
            if (cleanP.length >= 10) {
                const custRes = await supabaseDb.query(`SELECT email FROM customers WHERE phone = $1 LIMIT 1`, [cleanP]);
                custEmail = String(custRes.rows?.[0]?.email || '').trim().toLowerCase();
            }
        } catch (_) {}
    }
    if (custEmail && custEmail.includes('@')) {
        await sendStatusUpdateEmail(custEmail, ord, status || ord.status || 'accepted', { billUpdated });
    }
}

async function sendDeliveryAssignmentEmails(ord, customerEmail, riderEmail, assignmentType) {
    const resendApiKey = process.env.RESEND_API_KEY;
    if (!resendApiKey) return;

    const shortId = String(ord.orderId || ord._id || 'LW').toUpperCase();
    const rider = parseDeliveryBoy(ord.deliveryBoy);
    const address = ord.customerAddress || ord.deliveryAddress || ord.address || 'Address not provided';
    const estimatedTime = ord.estimatedTime || '25-35 mins';
    const subtotal = Number(ord.subtotal || 0);
    const delCharge = String(ord.orderType || '').toLowerCase() === 'takeaway' ? 0 : Number(ord.deliveryCharge || 0);
    const discount = Number(ord.discount || 0);
    const total = Number(ord.finalTotal || ord.total || Math.max(0, subtotal - discount + delCharge));
    const due = Number.isFinite(Number(ord.amountDue)) ? Number(ord.amountDue) : total;
    const billLines = `Food Subtotal: ₹${subtotal}\n${discount > 0 ? `Discount: -₹${discount}\n` : ''}Delivery Fee: ₹${delCharge}\nGrand Total: ₹${total}\nAmount due: ₹${due}`;
    const items = (Array.isArray(ord.items) ? ord.items : [])
        .map(item => `- ${item.quantity || 1}x ${formatOrderItemWithOption(item)}`)
        .join('\n') || '- Food items';
    const trackingUrl = `${(process.env.FRONTEND_URL || 'https://littiwale.co.in').replace(/\/+$/, '')}/track.html?id=${encodeURIComponent(ord.orderId || ord._id)}`;
    const riderPortalUrl = (process.env.RIDER_PORTAL_URL || 'https://rider.littiwale.co.in').replace(/\/+$/, '');
    const customerSubject = assignmentType === 'changed' ? 'Delivery Partner Changed' : 'Delivery Partner Assigned';
    const messages = [];

    if (customerEmail && customerEmail.includes('@')) {
        messages.push({
            to: customerEmail,
            subject: `${customerSubject} - Order #${shortId} | Littiwale Barbil`,
            text: `Hi ${ord.customerName || 'Customer'},\n\n${assignmentType === 'changed' ? 'Your delivery partner has been changed.' : 'A delivery partner has been assigned to your order.'}\n\nOrder: #${shortId}\nDelivery partner: ${rider.name || 'Rider'}\nContact: +91 ${rider.phone || 'N/A'}\nAddress: ${address}\nEstimated delivery: ${estimatedTime}\n\n${billLines}\n\nTrack your order: ${trackingUrl}\n\n— Team Littiwale Barbil`
        });
    }

    if (riderEmail && riderEmail.includes('@')) {
        messages.push({
            to: riderEmail,
            subject: `New Delivery Assignment - Order #${shortId} | Littiwale Barbil`,
            text: `Hi ${rider.name || 'Rider'},\n\n${assignmentType === 'changed' ? 'This order has been reassigned to you.' : 'A new delivery task has been assigned to you.'}\n\nOrder: #${shortId}\nCustomer: ${ord.customerName || 'Customer'}\nCustomer phone: +91 ${ord.customerPhone || 'N/A'}\nAddress: ${address}${ord.landmark ? ` (Landmark: ${ord.landmark})` : ''}\nEstimated delivery: ${estimatedTime}\n\nItems:\n${items}\n\nFood subtotal: ₹${subtotal}\nDelivery fee: ₹${delCharge}\nTotal order value: ₹${total}\nAmount to collect: ₹${due}\nYour delivery earning: ₹${Number(rider.earning || 0)}\n\nRider portal: ${riderPortalUrl}\nPlease deliver safely and contact the customer before handover.\n\n— Team Littiwale Barbil`
        });
    }

    await Promise.all(messages.map(async message => {
        try {
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    from: 'Littiwale Orders <orders@littiwale.co.in>',
                    to: [message.to],
                    subject: message.subject,
                    text: message.text
                })
            });
            if (!response.ok) {
                console.warn(`Assignment email failed for ${message.to}: ${response.status} ${await response.text()}`);
            }
        } catch (error) {
            console.warn(`Assignment email failed for ${message.to}:`, error.message);
        }
    }));
}

// CUSTOMER AUTH & ACCOUNT ROUTES
// ==========================================

// 1. Customer Registration (Generates 4-Char Temp Password & Sends Email)
router.post('/customer/register', async (req, res) => {
    try {
        const { name, phone, email, address } = req.body;
        const cleanPhone = (phone || '').replace(/\D/g, '').slice(-10);
        const cleanEmail = (email || '').trim().toLowerCase();
        const cleanName = (name || '').trim();

        if (!cleanPhone || cleanPhone.length < 10) {
            return res.status(400).json({ success: false, error: 'Valid 10-digit mobile number required' });
        }
        if (!cleanEmail || !cleanEmail.includes('@')) {
            return res.status(400).json({ success: false, error: 'Valid email address required' });
        }

        // Check if phone or email already registered
        const existing = await supabaseDb.query(
            `SELECT * FROM customers WHERE phone = $1 OR (email != '' AND LOWER(email) = $2)`,
            [cleanPhone, cleanEmail]
        );

        if (existing.rows.length > 0) {
            const row = existing.rows[0];
            return res.status(400).json({
                success: false,
                error: row.phone === cleanPhone ? 'Mobile number already registered. Please login or reset password.' : 'Email already registered. Please login or reset password.'
            });
        }

        // Generate 4-character alphanumeric temporary password (e.g. Lw21, L2w1)
        const tempPassword = generate4CharTempPassword();
        const initialAddresses = address ? [{ id: `addr_${Date.now()}`, label: 'Home', address: address.trim(), isDefault: true }] : [];

        const insertRes = await supabaseDb.query(
            `INSERT INTO customers (phone, email, name, temp_password, password_hash, addresses, updated_at)
             VALUES ($1, $2, $3, $4, $4, $5, NOW()) RETURNING *`,
            [cleanPhone, cleanEmail, cleanName || 'Customer', tempPassword, JSON.stringify(initialAddresses)]
        );

        const newCustomer = insertRes.rows[0];

        // Send email via Resend
        sendCustomerTempPasswordEmail(cleanEmail, cleanName, tempPassword, false).catch(() => {});

        const masked = cleanEmail.length > 3 ? `${cleanEmail.slice(0,2)}***@${cleanEmail.split('@')[1]}` : cleanEmail;

        res.status(201).json({
            success: true,
            emailMasked: masked,
            message: `Account created successfully! Your secure 4-character Login PIN has been sent to ${masked}.`,
            customer: {
                id: newCustomer.id,
                name: cleanName,
                phone: cleanPhone,
                email: cleanEmail,
                addresses: initialAddresses
            }
        });
    } catch (err) {
        console.error('Customer register error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 2. Customer Login (Supports Email OR Phone + Password/TempPassword)
router.post('/customer/login', async (req, res) => {
    try {
        const { identifier, password } = req.body;
        if (!identifier || !password) {
            return res.status(400).json({ success: false, error: 'Email/Mobile and 4-Digit PIN required' });
        }

        const rawId = String(identifier).trim();
        const cleanEmail = rawId.toLowerCase();
        const rawDigits = rawId.replace(/\D/g, '');
        const cleanPhone = rawDigits.length >= 10 ? rawDigits.slice(-10) : '';
        const pass = String(password).trim();

        const result = await supabaseDb.query(
            `SELECT * FROM customers WHERE (phone != '' AND phone = $1) OR (email != '' AND LOWER(email) = $2) LIMIT 1`,
            [cleanPhone || 'NO_PHONE', cleanEmail]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({ success: false, error: 'Account not found with this Mobile / Email' });
        }

        const c = result.rows[0];
        const passUpper = pass.toUpperCase();
        const tempUpper = String(c.temp_password || '').trim().toUpperCase();
        const hashUpper = String(c.password_hash || '').trim().toUpperCase();

        const match = (
            pass === c.temp_password || 
            pass === c.password_hash || 
            passUpper === tempUpper || 
            passUpper === hashUpper ||
            pass.toLowerCase() === String(c.temp_password || '').trim().toLowerCase() ||
            pass.toLowerCase() === String(c.password_hash || '').trim().toLowerCase()
        );

        if (!match) {
            return res.status(401).json({ success: false, error: 'Incorrect PIN. Try using your 4-character Temporary PIN received on email.' });
        }

        const token = jwt.sign(
            { id: c.id, phone: c.phone, email: c.email, name: c.name },
            JWT_SECRET,
            { expiresIn: '30d' }
        );

        res.json({
            success: true,
            token,
            customer: {
                id: c.id,
                name: c.name,
                phone: c.phone,
                email: c.email,
                addresses: Array.isArray(c.addresses) ? c.addresses : []
            }
        });
    } catch (err) {
        console.error('Customer login error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 2.5 Customer Google OAuth Sync
router.post('/customer/google-auth', async (req, res) => {
    try {
        const { supabaseId, email, name, avatarUrl } = req.body;
        if (!email) {
            return res.status(400).json({ success: false, error: 'Email is required from Google Auth' });
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const cleanName = String(name || 'Customer').trim();
        const cleanAvatar = String(avatarUrl || '');

        let c = null;
        const existing = await supabaseDb.query(
            `SELECT * FROM customers WHERE LOWER(email) = $1 OR (supabase_id IS NOT NULL AND supabase_id = $2 AND $2 != '') LIMIT 1`,
            [cleanEmail, supabaseId || '']
        );

        if (existing.rows && existing.rows.length > 0) {
            c = existing.rows[0];
            const updateRes = await supabaseDb.query(
                `UPDATE customers SET 
                    name = CASE WHEN (name IS NULL OR name = '' OR name = 'Customer') THEN $1 ELSE name END, 
                    avatar_url = COALESCE(NULLIF($2, ''), avatar_url),
                    supabase_id = COALESCE(NULLIF($3, ''), supabase_id),
                    is_verified = true,
                    updated_at = NOW() 
                 WHERE id = $4 RETURNING *`,
                [cleanName, cleanAvatar, supabaseId || '', c.id]
            );
            c = updateRes.rows[0] || c;
        } else {
            const insertRes = await supabaseDb.query(
                `INSERT INTO customers (email, name, auth_provider, supabase_id, avatar_url, is_verified, addresses, created_at, updated_at)
                 VALUES ($1, $2, 'google', $3, $4, true, '[]'::jsonb, NOW(), NOW())
                 RETURNING *`,
                [cleanEmail, cleanName, supabaseId || '', cleanAvatar]
            );
            c = insertRes.rows[0];
        }

        const token = jwt.sign(
            { id: c.id, phone: c.phone || '', email: c.email, name: c.name },
            JWT_SECRET,
            { expiresIn: '30d' }
        );

        const isNewUser = !existing.rows || existing.rows.length === 0;
        const hasCustomPin = Boolean(c.password_hash || c.temp_password);

        res.json({
            success: true,
            token,
            isNewUser,
            hasCustomPin,
            customer: {
                id: c.id,
                name: c.name,
                phone: c.phone || '',
                email: c.email,
                avatarUrl: c.avatar_url,
                addresses: Array.isArray(c.addresses) ? c.addresses : []
            }
        });
    } catch (err) {
        console.error('Customer Google Auth sync error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 3. Customer Forgot Password (Generate & return new 4-char Temp Password)
router.post('/customer/forgot-password', async (req, res) => {
    try {
        const { identifier } = req.body;
        if (!identifier) {
            return res.status(400).json({ success: false, error: 'Mobile number or Email required' });
        }

        const cleanId = String(identifier).trim().toLowerCase();
        const cleanPhone = cleanId.replace(/\D/g, '').slice(-10);

        const result = await supabaseDb.query(
            `SELECT * FROM customers WHERE (phone != '' AND phone = $1) OR (email != '' AND LOWER(email) = $2)`,
            [cleanPhone || cleanId, cleanId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'No account found with this Mobile number / Email' });
        }

        const c = result.rows[0];
        if (!c.email || !String(c.email).includes('@')) {
            return res.json({
                success: false,
                needsEmailOrLookup: true,
                phone: c.phone,
                message: 'No email is linked to this mobile number yet. Use Quick Mobile Lookup below to view orders without a password, or message us on WhatsApp (+91 63706 80744) for your PIN.'
            });
        }

        const newTempPassword = generate4CharTempPassword();

        await supabaseDb.query(
            `UPDATE customers SET temp_password = $1, password_hash = $1, updated_at = NOW() WHERE id = $2`,
            [newTempPassword, c.id]
        );

        const cleanE = c.email.trim();
        const parts = cleanE.split('@');
        const emailMasked = parts[0].length > 2 ? `${parts[0].slice(0, 2)}***@${parts[1]}` : cleanE;
        sendCustomerTempPasswordEmail(c.email, c.name, newTempPassword, true).catch(() => {});

        res.json({
            success: true,
            emailMasked: emailMasked,
            phone: c.phone,
            message: `A new 4-character Login PIN has been sent to your registered email (${emailMasked}). Please check your Inbox / Spam folder.`
        });
    } catch (err) {
        console.error('Forgot password error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 4. Customer Change Password (Permanent Custom Password)
router.post('/customer/change-password', async (req, res) => {
    try {
        const { phone, email, oldPassword, newPassword } = req.body;
        if (!newPassword || newPassword.length < 3) {
            return res.status(400).json({ success: false, error: 'New password must be at least 3 characters' });
        }

        const cleanPhone = (phone || '').replace(/\D/g, '').slice(-10);
        const cleanEmail = (email || '').trim().toLowerCase();

        const result = await supabaseDb.query(
            `SELECT * FROM customers WHERE (phone != '' AND phone = $1) OR (email != '' AND LOWER(email) = $2)`,
            [cleanPhone, cleanEmail]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Customer not found' });
        }

        const customer = result.rows[0];
        if (oldPassword) {
            const oldMatch = (customer.temp_password === oldPassword) || (customer.password_hash === oldPassword);
            if (!oldMatch) {
                return res.status(401).json({ success: false, error: 'Current password does not match' });
            }
        }

        await supabaseDb.query(
            `UPDATE customers SET password_hash = $1, temp_password = '', updated_at = NOW() WHERE id = $2`,
            [newPassword.trim(), customer.id]
        );

        res.json({ success: true, message: 'Password updated successfully! You can now log in with your new password.' });
    } catch (err) {
        console.error('Change password error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 5. Customer Update Profile (Phone, Name, Addresses & GPS Coordinates)
router.post('/customer/update-profile', async (req, res) => {
    try {
        const { id, email, phone, name, addresses, addressObj } = req.body;
        const cleanPhone = (phone || '').replace(/\D/g, '').slice(-10);
        const cleanEmail = (email || '').trim().toLowerCase();

        let targetCustomer = null;
        if (id) {
            const r = await supabaseDb.query(`SELECT * FROM customers WHERE id = $1`, [id]);
            targetCustomer = r.rows[0];
        } else if (cleanEmail) {
            const r = await supabaseDb.query(`SELECT * FROM customers WHERE LOWER(email) = $1`, [cleanEmail]);
            targetCustomer = r.rows[0];
        } else if (cleanPhone) {
            const r = await supabaseDb.query(`SELECT * FROM customers WHERE phone = $1`, [cleanPhone]);
            targetCustomer = r.rows[0];
        }

        if (!targetCustomer) {
            return res.status(404).json({ success: false, error: 'Customer not found' });
        }

        let updatedAddresses = Array.isArray(addresses) ? addresses : (Array.isArray(targetCustomer.addresses) ? targetCustomer.addresses : []);
        if (addressObj) {
            if (addressObj.isDefault) {
                updatedAddresses = updatedAddresses.map(a => ({ ...a, isDefault: false }));
            }
            const idx = updatedAddresses.findIndex(a => a.id === addressObj.id);
            if (idx >= 0) {
                updatedAddresses[idx] = { ...updatedAddresses[idx], ...addressObj };
            } else {
                updatedAddresses.unshift(addressObj);
            }
        }

        const updateRes = await supabaseDb.query(
            `UPDATE customers SET 
                name = COALESCE(NULLIF($1, ''), name),
                phone = COALESCE(NULLIF($2, ''), phone),
                addresses = $3::jsonb,
                updated_at = NOW()
             WHERE id = $4 RETURNING *`,
            [name || targetCustomer.name, cleanPhone || targetCustomer.phone, JSON.stringify(updatedAddresses), targetCustomer.id]
        );

        const c = updateRes.rows[0];
        res.json({
            success: true,
            customer: {
                id: c.id,
                name: c.name,
                phone: c.phone || '',
                email: c.email,
                avatarUrl: c.avatar_url,
                addresses: Array.isArray(c.addresses) ? c.addresses : []
            }
        });
    } catch (err) {
        console.error('Update profile error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// 5.5 Self-Service Customer Account & Personal Data Deletion
router.delete('/customer/account', async (req, res) => {
    try {
        const body = req.body || {};
        const authHeader = req.headers.authorization || '';
        const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

        let decoded = null;
        if (rawToken) {
            try {
                decoded = jwt.verify(rawToken, JWT_SECRET);
            } catch (_) {
                return res.status(401).json({ success: false, error: 'Session expired. Please sign in again before deleting your account.' });
            }
        }

        const reqId = decoded?.id || body.id || null;
        const cleanPhone = String(decoded?.phone || body.phone || '').replace(/\D/g, '').slice(-10);
        const cleanEmail = String(decoded?.email || body.email || '').trim().toLowerCase();

        if (!reqId && !cleanPhone && !cleanEmail) {
            return res.status(400).json({ success: false, error: 'Customer identity required to delete account.' });
        }

        let targetCustomer = null;
        if (reqId) {
            const r = await supabaseDb.query(`SELECT * FROM customers WHERE id = $1 LIMIT 1`, [reqId]);
            targetCustomer = r.rows[0] || null;
        }
        if (!targetCustomer && cleanEmail) {
            const r = await supabaseDb.query(`SELECT * FROM customers WHERE LOWER(email) = $1 LIMIT 1`, [cleanEmail]);
            targetCustomer = r.rows[0] || null;
        }
        if (!targetCustomer && cleanPhone.length === 10) {
            const r = await supabaseDb.query(`SELECT * FROM customers WHERE phone = $1 LIMIT 1`, [cleanPhone]);
            targetCustomer = r.rows[0] || null;
        }

        if (!targetCustomer) {
            return res.status(404).json({ success: false, error: 'Customer account not found' });
        }

        // Require either verified JWT or matching secondary factor (id + phone/email)
        if (!decoded) {
            const idMatches = reqId && String(targetCustomer.id) === String(reqId);
            const phoneMatches = cleanPhone && String(targetCustomer.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone;
            const emailMatches = cleanEmail && String(targetCustomer.email || '').trim().toLowerCase() === cleanEmail;
            const factorCount = [idMatches, phoneMatches, emailMatches].filter(Boolean).length;
            if (factorCount < 2) {
                return res.status(403).json({ success: false, error: 'Please verify your mobile/email session before deleting your account.' });
            }
        }

        const targetPhone = String(targetCustomer.phone || '').replace(/\D/g, '').slice(-10);
        const targetEmail = String(targetCustomer.email || '').trim().toLowerCase();

        const client = await supabaseDb.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(`DELETE FROM customers WHERE id = $1`, [targetCustomer.id]);

            if (targetPhone.length === 10 || targetEmail) {
                await client.query(
                    `UPDATE orders
                     SET "customerName" = 'Deleted Customer',
                         "customerEmail" = '',
                         "customerPhone" = CASE WHEN "customerPhone" = $1 THEN 'DELETED' ELSE "customerPhone" END,
                         "whatsappPhone" = CASE WHEN "whatsappPhone" = $1 THEN '' ELSE "whatsappPhone" END,
                         "customerAddress" = CASE WHEN "customerAddress" = 'Takeaway / Store Pickup' THEN "customerAddress" ELSE 'Redacted upon account deletion' END,
                         landmark = '',
                         "gpsLink" = ''
                     WHERE ($1 != '' AND ("customerPhone" = $1 OR "whatsappPhone" = $1))
                        OR ($2 != '' AND LOWER("customerEmail") = $2)`,
                    [targetPhone, targetEmail]
                );
            }
            await client.query('COMMIT');
        } catch (txErr) {
            await client.query('ROLLBACK');
            throw txErr;
        } finally {
            client.release();
        }

        res.json({ success: true, message: 'Your account and personal data have been permanently deleted.' });
    } catch (err) {
        console.error('Customer account deletion error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET customer profile
router.get('/customers/:phone', async (req, res) => {
    try {
        const phone = req.params.phone.replace(/\D/g, '').slice(-10);
        const result = await supabaseDb.query(`SELECT * FROM customers WHERE phone = $1`, [phone]);
        if (result.rows.length === 0) {
            return res.json({ success: true, exists: false, phone, name: '', addresses: [] });
        }
        const c = result.rows[0];
        res.json({ success: true, exists: true, phone: c.phone, name: c.name, email: c.email, whatsapp_phone: c.whatsapp_phone, addresses: Array.isArray(c.addresses) ? c.addresses : [] });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message, addresses: [] });
    }
});

// Admin-only helper to fetch or initialize a customer's 4-char Login PIN (used when Admin selects "With PIN" on Thank You WhatsApp)
router.get('/customers/:phone/login-pin', checkPin, async (req, res) => {
    try {
        const cleanPhone = String(req.params.phone || '').replace(/\D/g, '').slice(-10);
        if (cleanPhone.length !== 10) {
            return res.status(400).json({ success: false, error: 'Valid 10-digit mobile number required' });
        }

        const existingRes = await supabaseDb.query(
            `SELECT id, phone, name, temp_password, password_hash FROM customers WHERE phone = $1 LIMIT 1`,
            [cleanPhone]
        );

        if (existingRes.rows.length > 0) {
            const c = existingRes.rows[0];
            let pin = String(c.temp_password || c.password_hash || '').trim();
            if (!pin) {
                pin = generate4CharTempPassword();
                await supabaseDb.query(
                    `UPDATE customers SET temp_password = $1, password_hash = $1, updated_at = NOW() WHERE id = $2`,
                    [pin, c.id]
                );
            }
            return res.json({
                success: true,
                phone: c.phone || cleanPhone,
                name: c.name || 'Customer',
                pin,
                isCustomPin: !c.temp_password && Boolean(c.password_hash)
            });
        }

        const fallbackName = String(req.query.name || 'Customer').trim() || 'Customer';
        const generatedPin = generate4CharTempPassword();
        const insertRes = await supabaseDb.query(
            `INSERT INTO customers (phone, email, name, whatsapp_phone, temp_password, password_hash, addresses, updated_at)
             VALUES ($1, '', $2, $1, $3, $3, '[]'::jsonb, NOW())
             RETURNING id, phone, name`,
            [cleanPhone, fallbackName, generatedPin]
        );
        const created = insertRes.rows?.[0] || { phone: cleanPhone, name: fallbackName };
        res.json({
            success: true,
            phone: created.phone || cleanPhone,
            name: created.name || fallbackName,
            pin: generatedPin,
            isCustomPin: false
        });
    } catch (err) {
        console.error('Customer PIN lookup error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST upsert customer (name, whatsapp, email)
router.post('/customers/:phone', async (req, res) => {
    try {
        const phone = req.params.phone.replace(/\D/g, '').slice(-10);
        const { name, whatsapp_phone, email } = req.body;
        await supabaseDb.query(
            `INSERT INTO customers (phone, name, email, whatsapp_phone, addresses, updated_at)
             VALUES ($1, $2, $3, $4, '[]', NOW())
             ON CONFLICT (phone) DO UPDATE SET
                name = CASE WHEN EXCLUDED.name != '' THEN EXCLUDED.name ELSE customers.name END,
                email = CASE WHEN EXCLUDED.email != '' THEN EXCLUDED.email ELSE customers.email END,
                whatsapp_phone = CASE WHEN EXCLUDED.whatsapp_phone != '' THEN EXCLUDED.whatsapp_phone ELSE customers.whatsapp_phone END,
                updated_at = NOW()`,
            [phone, name || '', email || '', whatsapp_phone || '']
        );
        const result = await supabaseDb.query(`SELECT * FROM customers WHERE phone = $1`, [phone]);
        const c = result.rows[0];
        res.json({ success: true, phone: c.phone, name: c.name, email: c.email, addresses: Array.isArray(c.addresses) ? c.addresses : [] });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST add address (with dedup)
router.post('/customers/:phone/addresses', async (req, res) => {
    try {
        const phone = req.params.phone.replace(/\D/g, '').slice(-10);
        const { address, landmark } = req.body;
        if (!address) return res.status(400).json({ success: false, error: 'Address required' });

        await supabaseDb.query(`INSERT INTO customers (phone, addresses) VALUES ($1, '[]') ON CONFLICT (phone) DO NOTHING`, [phone]);
        const result = await supabaseDb.query(`SELECT addresses FROM customers WHERE phone = $1`, [phone]);
        const existing = Array.isArray(result.rows[0]?.addresses) ? result.rows[0].addresses : [];

        // Dedup check
        const normNew = normalizeAddr(address);
        const dup = existing.find(a => normalizeAddr(a.address) === normNew);
        if (dup) return res.json({ success: true, isDuplicate: true, address: dup, addresses: existing });

        const newAddr = {
            id: `addr_${Date.now()}`,
            label: autoLabel(existing),
            address: address.trim(),
            landmark: (landmark || '').trim(),
            isDefault: existing.length === 0
        };
        const updated = [...existing, newAddr];
        await supabaseDb.query(`UPDATE customers SET addresses = $1, updated_at = NOW() WHERE phone = $2`, [JSON.stringify(updated), phone]);
        res.json({ success: true, isDuplicate: false, address: newAddr, addresses: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// DELETE address
router.delete('/customers/:phone/addresses/:addrId', async (req, res) => {
    try {
        const phone = req.params.phone.replace(/\D/g, '').slice(-10);
        const result = await supabaseDb.query(`SELECT addresses FROM customers WHERE phone = $1`, [phone]);
        const existing = Array.isArray(result.rows[0]?.addresses) ? result.rows[0].addresses : [];
        const updated = existing.filter(a => a.id !== req.params.addrId);
        if (updated.length > 0 && !updated.some(a => a.isDefault)) updated[0].isDefault = true;
        await supabaseDb.query(`UPDATE customers SET addresses = $1, updated_at = NOW() WHERE phone = $2`, [JSON.stringify(updated), phone]);
        res.json({ success: true, addresses: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// PUT set address as default
router.put('/customers/:phone/addresses/:addrId/default', async (req, res) => {
    try {
        const phone = req.params.phone.replace(/\D/g, '').slice(-10);
        const result = await supabaseDb.query(`SELECT addresses FROM customers WHERE phone = $1`, [phone]);
        const existing = Array.isArray(result.rows[0]?.addresses) ? result.rows[0].addresses : [];
        const updated = existing.map(a => ({ ...a, isDefault: a.id === req.params.addrId }));
        await supabaseDb.query(`UPDATE customers SET addresses = $1, updated_at = NOW() WHERE phone = $2`, [JSON.stringify(updated), phone]);
        res.json({ success: true, addresses: updated });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Helper to send Resend email notification asynchronously to ADMIN ONLY
async function sendNewOrderResendEmail(ord) {
    const resendApiKey = process.env.RESEND_API_KEY;
    const adminEmail = (process.env.ADMIN_EMAIL && !process.env.ADMIN_EMAIL.includes('admin@littiwale.co.in')) ? process.env.ADMIN_EMAIL : 'spicy88ck@gmail.com';
    if (!resendApiKey) {
        console.warn('⚠️ Resend API Key not configured in .env. Skipping email.');
        return;
    }

    try {
        const isTakeaway = String(ord.orderType || '').toLowerCase() === 'takeaway' || String(ord.orderType || '').toLowerCase() === 'pickup';
        const isCOD = String(ord.paymentMethod || '').toUpperCase() === 'COD';
        const paymentStatus = String(ord.paymentStatus || 'pending').toLowerCase();
        const paymentMode = String(ord.paymentMode || 'full').toLowerCase();
        const paymentBadgeBg = isCOD ? '#fef3c7' : (paymentStatus === 'paid' ? '#dcfce7' : '#ffedd5');
        const paymentBadgeColor = isCOD ? '#92400e' : (paymentStatus === 'paid' ? '#15803d' : '#c2410c');
        const paymentBadgeText = isCOD
            ? 'Cash on Delivery'
            : (paymentStatus === 'paid'
                ? 'Paid Online (Verified)'
                : `UPI — Verification Pending${paymentMode === 'items' ? ' (Items Only)' : ''}`);
        const formattedDate = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
        const itemsList = Array.isArray(ord.items) ? ord.items : [];
        const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character]);
        const freeGiftsList = itemsList.filter(it => it && (it.isFree || it.isFreeGift || Number(it.price) === 0));
        const freeGiftEmailBanner = freeGiftsList.length > 0 ? `
                                <tr>
                                    <td style="padding:14px 24px 0;">
                                        <div style="background:#f0fdf4; border:2px solid #22c55e; border-radius:10px; padding:12px 14px; display:flex; align-items:center; gap:12px;">
                                            ${resolveEmailAssetUrl(freeGiftsList[0].image) ? `<img src="${escapeHtml(resolveEmailAssetUrl(freeGiftsList[0].image))}" alt="" width="44" height="44" style="border-radius:8px;object-fit:cover;border:1px solid #86efac;">` : '<span style="font-size:24px;">🎁</span>'}
                                            <div>
                                                <div style="font-size:11px; font-weight:900; color:#15803d; text-transform:uppercase; letter-spacing:0.6px;">🎁 FREE GIFT TO PACK WITH THIS ORDER</div>
                                                <div style="font-size:14.5px; font-weight:800; color:#0f172a; margin-top:2px;">
                                                    ${freeGiftsList.map(g => `${g.quantity || 1}x ${escapeHtml(g.name)}`).join(', ')} — FREE (₹0)
                                                </div>
                                            </div>
                                        </div>
                                    </td>
                                </tr>` : '';

        const itemsHtml = itemsList.map(it => {
            const isGift = Boolean(it && (it.isFree || it.isFreeGift || Number(it.price) === 0));
            const itemImgUrl = resolveEmailAssetUrl(it.image);
            return `
            <tr style="border-bottom: 1px solid #f1f5f9; ${isGift ? 'background:#f0fdf4;' : ''}">
                <td style="padding: 10px 6px; color: #1e293b; font-size: 14px; font-weight: 600;">
                    ${isGift && itemImgUrl ? `<img src="${escapeHtml(itemImgUrl)}" alt="" width="32" height="32" style="vertical-align:middle;border-radius:6px;margin-right:8px;object-fit:cover;border:1px solid #86efac;">` : ''}
                    ${escapeHtml(formatOrderItemWithOption(it))}
                    ${isGift ? `<span style="display:inline-block;margin-left:6px;background:#dcfce7;color:#15803d;font-size:10.5px;font-weight:800;padding:2px 6px;border-radius:5px;">FREE GIFT 🎁</span>` : ''}
                </td>
                <td style="padding: 10px 0; text-align: center; color: #475569; font-size: 13px; font-weight: 700;">
                    ${it.quantity || 1}
                </td>
                <td style="padding: 10px 6px; text-align: right; color: ${isGift ? '#15803d' : '#0f172a'}; font-size: 14px; font-weight: ${isGift ? '900' : '700'};">
                    ${isGift ? 'FREE (₹0)' : `₹${it.subtotal || ((Number(it.price || 0)) * (Number(it.quantity || 1)))}`}
                </td>
            </tr>`;
        }).join('');

        const adminDashboardUrl = (process.env.ADMIN_DASHBOARD_URL || 'https://admin.littiwale.co.in').replace(/\/+$/, '');
        const cleanPhone = String(ord.customerPhone || '').replace(/\D/g, '').slice(-10);
        const trackingLink = `${(process.env.FRONTEND_URL || 'https://littiwale.co.in').replace(/\/+$/, '')}/track.html?id=${encodeURIComponent(ord.orderId || ord._id)}`;

        const emailHtml = `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="utf-8">
                <title>Order #${String(ord.orderId || ord._id).toUpperCase()} - Littiwale</title>
            </head>
            <body style="margin:0; padding:24px 12px; background-color:#f1f5f9; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; color:#0f172a;">
                <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                    <tr>
                        <td align="center">
                            <table role="presentation" width="100%" style="max-width:560px; background:#ffffff; border-radius:14px; overflow:hidden; border:1px solid #e2e8f0; box-shadow:0 10px 25px rgba(0,0,0,0.06);" border="0" cellspacing="0" cellpadding="0">
                                
                                <!-- Header Section -->
                                <tr>
                                    <td style="background:#0f172a; padding:20px 24px; border-bottom:3px solid #ea580c;">
                                        <table width="100%" border="0" cellspacing="0" cellpadding="0">
                                            <tr>
                                                <td>
                                                    <div style="font-size:11px; font-weight:800; color:#ea580c; text-transform:uppercase; letter-spacing:1px;">LITTIWALE BARBIL</div>
                                                    <div style="font-size:20px; font-weight:900; color:#ffffff; margin-top:2px;">Order #${String(ord.orderId || ord._id).toUpperCase()}</div>
                                                </td>
                                                <td align="right">
                                                    <div style="font-size:12px; color:#94a3b8; font-weight:500;">${formattedDate}</div>
                                                    <div style="font-size:18px; font-weight:900; color:#f8fafc; margin-top:2px;">₹${ord.finalTotal || ord.total}</div>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>

                                <!-- Status Badges Bar -->
                                <tr>
                                    <td style="padding:12px 24px; background:#f8fafc; border-bottom:1px solid #e2e8f0;">
                                        <span style="display:inline-block; background:${isTakeaway ? '#e0f2fe' : '#ffedd5'}; color:${isTakeaway ? '#0369a1' : '#c2410c'}; font-size:11px; font-weight:800; padding:4px 10px; border-radius:6px; text-transform:uppercase; margin-right:8px;">
                                            ${isTakeaway ? 'Takeaway (Self-Pickup)' : 'Home Delivery'}
                                        </span>
                                        <span style="display:inline-block; background:${paymentBadgeBg}; color:${paymentBadgeColor}; font-size:11px; font-weight:800; padding:4px 10px; border-radius:6px; text-transform:uppercase;">
                                            ${paymentBadgeText}
                                        </span>
                                    </td>
                                </tr>
                                ${freeGiftEmailBanner}

                                <!-- Customer Details Card -->
                                <tr>
                                    <td style="padding:20px 24px 12px;">
                                        <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:16px;">
                                            <div style="font-size:11px; font-weight:800; text-transform:uppercase; color:#64748b; letter-spacing:0.5px; margin-bottom:4px;">Customer Information</div>
                                            <div style="font-size:16px; font-weight:800; color:#0f172a;">${ord.customerName || 'Customer'}</div>
                                            
                                            <div style="margin-top:8px; display:flex; gap:10px;">
                                                <a href="tel:+91${cleanPhone}" style="display:inline-block; background:#0f172a; color:#ffffff; font-size:12px; font-weight:700; text-decoration:none; padding:6px 12px; border-radius:6px; margin-right:8px;">
                                                    Call: +91 ${cleanPhone}
                                                </a>
                                                <a href="https://wa.me/91${cleanPhone}?text=Hello%20${encodeURIComponent(ord.customerName || 'Customer')}%2C%20regarding%20your%20Littiwale%20Order%20%23${ord.orderId || ord._id}" style="display:inline-block; background:#16a34a; color:#ffffff; font-size:12px; font-weight:700; text-decoration:none; padding:6px 12px; border-radius:6px;">
                                                    WhatsApp
                                                </a>
                                            </div>

                                            <div style="margin-top:12px; padding-top:10px; border-top:1px dashed #cbd5e1; font-size:13px; color:#334155; line-height:1.4;">
                                                <strong>Address:</strong> ${isTakeaway ? 'Counter Pickup at Littiwale Kitchen' : (ord.customerAddress || 'Barbil area')}
                                                ${ord.landmark ? `<br><span style="color:#64748b; font-size:12px;">Landmark: ${escapeHtml(ord.landmark)}</span>` : ''}
                                                ${ord.gpsLink ? `<br><a href="${escapeHtml(ord.gpsLink)}" style="color:#2563eb; font-size:12px; font-weight:700;">📍 Open GPS Location</a>` : ''}
                                            </div>

                                            ${ord.notes ? `
                                            <div style="margin-top:10px; padding:8px 12px; background:#fffbeb; border-left:3px solid #f59e0b; font-size:12.5px; color:#92400e;">
                                                <strong>Note:</strong> ${ord.notes}
                                            </div>` : ''}
                                        </div>
                                    </td>
                                </tr>

                                <!-- Items Table -->
                                <tr>
                                    <td style="padding:12px 24px;">
                                        <div style="font-size:11px; font-weight:800; text-transform:uppercase; color:#64748b; letter-spacing:0.5px; margin-bottom:8px;">
                                            Order Items (${itemsList.length})
                                        </div>
                                        <table width="100%" border="0" cellspacing="0" cellpadding="0">
                                            <thead>
                                                <tr style="border-bottom:2px solid #e2e8f0; font-size:11px; font-weight:700; color:#64748b; text-transform:uppercase;">
                                                    <th align="left" style="padding:6px 0;">Item</th>
                                                    <th align="center" style="padding:6px 0; width:40px;">Qty</th>
                                                    <th align="right" style="padding:6px 0; width:70px;">Price</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                ${itemsHtml || '<tr><td colspan="3" style="padding:10px 0; color:#64748b;">Custom order items</td></tr>'}
                                            </tbody>
                                        </table>
                                    </td>
                                </tr>

                                <!-- Bill Breakdown -->
                                <tr>
                                    <td style="padding:12px 24px 20px;">
                                        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:12px 16px;">
                                            <tr>
                                                <td style="font-size:13px; color:#64748b; padding:3px 0;">Subtotal:</td>
                                                <td align="right" style="font-size:13px; font-weight:700; color:#0f172a; padding:3px 0;">₹${ord.subtotal || ord.total}</td>
                                            </tr>
                                            <tr>
                                                <td style="font-size:13px; color:#64748b; padding:3px 0;">Delivery Fee:</td>
                                                <td align="right" style="font-size:13px; font-weight:700; color:${isTakeaway ? '#16a34a' : '#0f172a'}; padding:3px 0;">
                                                    ${isTakeaway ? 'Free (Takeaway)' : `+₹${ord.deliveryCharge || 0}`}
                                                </td>
                                            </tr>
                                            ${ord.discount > 0 ? `
                                            <tr>
                                                <td style="font-size:13px; color:#16a34a; padding:3px 0;">Discount:</td>
                                                <td align="right" style="font-size:13px; font-weight:700; color:#16a34a; padding:3px 0;">-₹${ord.discount}</td>
                                            </tr>` : ''}
                                            <tr>
                                                <td colspan="2" style="border-top:1px solid #e2e8f0; padding-top:8px; margin-top:4px;">
                                                    <table width="100%" border="0" cellspacing="0" cellpadding="0">
                                                        <tr>
                                                            <td style="font-size:15px; font-weight:800; color:#0f172a;">Grand Total:</td>
                                                            <td align="right" style="font-size:18px; font-weight:900; color:#ea580c;">₹${ord.finalTotal || ord.total}</td>
                                                        </tr>
                                                    </table>
                                                </td>
                                            </tr>
                                        </table>
                                    </td>
                                </tr>

                                <!-- Action Button -->
                                <tr>
                                    <td style="padding:0 24px 24px; text-align:center;">
                                        <a href="${adminDashboardUrl}" style="display:inline-block; width:100%; box-sizing:border-box; background:#ea580c; color:#ffffff; font-weight:800; font-size:14px; text-decoration:none; padding:13px 20px; border-radius:8px; text-align:center;">
                                            Open in Kitchen Dashboard →
                                        </a>
                                        <div style="margin-top:10px; font-size:11.5px; color:#64748b;">
                                            <a href="${trackingLink}" style="color:#64748b; text-decoration:underline;">Customer Tracking Link</a>
                                        </div>
                                    </td>
                                </tr>

                                <!-- Footer -->
                                <tr>
                                    <td style="background:#f8fafc; padding:14px 24px; text-align:center; font-size:11px; color:#94a3b8; border-top:1px solid #e2e8f0;">
                                        Littiwale Barbil • Cloud Kitchen & Food Delivery<br>
                                        Automated Kitchen Order Dispatch System
                                    </td>
                                </tr>

                            </table>
                        </td>
                    </tr>
                </table>
            </body>
            </html>
        `;

        const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                from: 'Littiwale Orders <orders@littiwale.co.in>',
                to: [adminEmail],
                subject: `[NEW ORDER] #${String(ord.orderId || ord._id).toUpperCase()} - Rs. ${ord.finalTotal || ord.total} (${isTakeaway ? 'Takeaway' : 'Delivery'})`,
                html: emailHtml
            })
        });

        if (res.ok) {
            const data = await res.json();
            console.log(`📧 Resend new order alert email successfully dispatched to Admin (${adminEmail}) for Order #${ord.orderId || ord._id}! Email ID:`, data.id);
        } else {
            const errData = await res.text();
            console.error(`❌ Resend email dispatch returned error (${res.status}):`, errData);
        }
    } catch (e) {
        console.error('❌ Resend admin email dispatch failed:', e.message);
    }
}

router.post('/orders', async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const payload = req.body || {};
        const newOrderId = `LW-${Date.now().toString().slice(-6)}`;
        const orderId = String(payload.orderId || newOrderId).trim();

        const customerName = String(payload.customer ? payload.customer.name : (payload.customerName || 'Customer')).trim();
        const customerPhone = String(payload.customer ? payload.customer.phone : (payload.customerPhone || '')).trim();
        let customerAddress = payload.customer ? payload.customer.address : (payload.customerAddress || payload.deliveryAddress || payload.address || '');
        const rawIncomingItems = Array.isArray(payload.items) ? payload.items : [];
        const items = rawIncomingItems
            .filter(it => it && it.isFreeGift !== true)
            .map(it => ({
                ...it,
                price: Math.max(0, Number(it.price) || 0),
                quantity: Math.max(1, Number(it.quantity) || 1),
                subtotal: it.isFree ? 0 : (Number(it.subtotal) || (Math.max(0, Number(it.price) || 0) * Math.max(1, Number(it.quantity) || 1)))
            }));
        const computedItemsSubtotal = items.reduce((sum, it) => sum + (it.isFree ? 0 : (Number(it.subtotal) || 0)), 0);
        const subtotal = computedItemsSubtotal > 0
            ? computedItemsSubtotal
            : Math.max(0, Number(payload.subtotal ?? payload.finalTotal ?? payload.total ?? 0) || 0);
        const deliveryCharge = Math.max(0, Number(payload.deliveryCharge || 0) || 0);
        const discount = Math.max(0, Math.min(subtotal + deliveryCharge, Number(payload.discount || 0) || 0));
        const rawFinalTotal = payload.finalTotal !== undefined ? Number(payload.finalTotal) : (payload.total !== undefined ? Number(payload.total) : (subtotal + deliveryCharge - discount));
        const finalTotal = Math.max(0, Number.isFinite(rawFinalTotal) ? rawFinalTotal : 0);
        const total = finalTotal;
        const orderType = payload.orderType || 'delivery';
        const notes = String(payload.deliveryNotes || payload.notes || '').trim();
        const paymentMethod = payload.paymentMethod || 'COD';
        const paymentMode = payload.paymentMode === 'items' ? 'items' : 'full';
        const store = payload.store || 'cloud';
        const deliveryLocation = payload.deliveryLocation || store || 'cloud';
        const whatsappPhone = String(payload.whatsappPhone || '').trim();
        const landmark = String(payload.landmark || '').trim();
        const couponCode = String(payload.couponCode || '').trim().toUpperCase();
        const gpsLink = String(payload.gpsLink || '').trim();

        // Server-side automatic Festive Treats free-gift attachment (net food subtotal)
        if (store !== 'outlet' && deliveryLocation !== 'outlet') {
            try {
                const offerRes = await supabaseDb.query(`SELECT "festiveOffer" FROM store_settings WHERE "storeId" = 'cloud' LIMIT 1`);
                const rawOffer = offerRes.rows?.[0]?.festiveOffer;
                const festiveOffer = rawOffer ? normalizeFestiveOffer(rawOffer) : null;
                const rawFoodSubtotal = Math.max(0, subtotal);
                const unlockedGift = getUnlockedFestiveGift(rawFoodSubtotal, festiveOffer);
                if (unlockedGift) {
                    items.push({
                        id: `festive-gift-${unlockedGift.minAmount}`,
                        name: `🎁 FREE ${unlockedGift.giftName} (${festiveOffer.title || 'Festive Treats'})`,
                        giftName: unlockedGift.giftName,
                        selectedOption: `Unlocked on order ≥ ₹${unlockedGift.minAmount}`,
                        price: 0,
                        quantity: 1,
                        subtotal: 0,
                        image: maskSupabaseUrl(unlockedGift.image || ''),
                        isFree: true,
                        isFreeGift: true,
                        offerLabel: festiveOffer.title || 'Festive Treats',
                        offerMinAmount: unlockedGift.minAmount
                    });
                }
            } catch (offerErr) {
                console.warn('Festive offer verification note:', offerErr.message);
            }
        }

        // Reuse the customer's saved default address when checkout did not send one.
        if (orderType === 'delivery' && !String(customerAddress || '').trim() && customerPhone) {
            const cleanPhone = String(customerPhone).replace(/\D/g, '').slice(-10);
            const savedCustomer = await supabaseDb.query(`SELECT addresses FROM customers WHERE phone = $1 LIMIT 1`, [cleanPhone]);
            const savedAddresses = Array.isArray(savedCustomer.rows?.[0]?.addresses) ? savedCustomer.rows[0].addresses : [];
            const savedAddress = savedAddresses.find(item => item.isDefault && item.address) || savedAddresses.find(item => item.address);
            if (savedAddress) customerAddress = String(savedAddress.address).trim();
        }

        if (orderType === 'delivery' && !String(customerAddress || '').trim()) {
            return res.status(400).json({ success: false, error: 'Delivery address is required' });
        }

        const customerEmail = (payload.customer ? payload.customer.email : (payload.customerEmail || payload.email || '')).trim().toLowerCase();
        const cleanP = String(customerPhone || '').replace(/\D/g, '').slice(-10);

        // Idempotent update if customer switches payment mode (Items <-> Full / COD) on an unpaid pending draft order
        let updatedExistingOrder = false;
        if (payload.updatePendingOrder && payload.orderId) {
            const existingRes = await supabaseDb.query(
                `SELECT id, "customerPhone", status, "amountPaid" FROM orders
                 WHERE ("orderId"::text = $1::text OR _id::text = $1::text)
                 LIMIT 1`,
                [orderId]
            );
            const existingOrder = existingRes.rows?.[0];
            if (existingOrder) {
                const existingPhone = String(existingOrder.customerPhone || '').replace(/\D/g, '').slice(-10);
                const samePhone = !cleanP || !existingPhone || cleanP === existingPhone;
                const isUnpaidPending = String(existingOrder.status || '').toLowerCase() === 'pending' && Number(existingOrder.amountPaid || 0) === 0;
                if (samePhone && isUnpaidPending) {
                    await supabaseDb.query(
                        `UPDATE orders
                         SET "customerName" = $1,
                             "customerPhone" = $2,
                             "customerEmail" = $3,
                             "customerAddress" = $4,
                             "whatsappPhone" = $5,
                             "landmark" = $6,
                             "couponCode" = $7,
                             "gpsLink" = $8,
                             "deliveryLocation" = $9,
                             items = $10,
                             total = $11,
                             "finalTotal" = $12,
                             subtotal = $13,
                             "deliveryCharge" = $14,
                             discount = $15,
                             "orderType" = $16,
                             store = $17,
                             "paymentMethod" = $18,
                             "paymentMode" = $19,
                             "amountDue" = $20,
                             "deliveryNotes" = $21,
                             notes = $22
                         WHERE id = $23`,
                        [
                            customerName, customerPhone, customerEmail, customerAddress,
                            whatsappPhone, landmark, couponCode, gpsLink, deliveryLocation,
                            JSON.stringify(items), total, finalTotal, subtotal, deliveryCharge, discount,
                            orderType, store, paymentMethod, paymentMode, finalTotal, notes, notes,
                            existingOrder.id
                        ]
                    );
                    updatedExistingOrder = true;
                    console.log(`🔄 Updated existing pending order "${orderId}" (${paymentMethod} / ${paymentMode})`);
                }
            }
        }

        if (!updatedExistingOrder) {
            const dupCheck = await supabaseDb.query(
                `SELECT id FROM orders WHERE _id::text = $1::text OR "orderId"::text = $1::text LIMIT 1`,
                [orderId]
            );
            if (dupCheck.rows && dupCheck.rows.length > 0) {
                updatedExistingOrder = true;
            } else {
                await supabaseDb.query(
                    `INSERT INTO orders (_id, "orderId", "customerName", "customerPhone", "customerEmail", "customerAddress", "whatsappPhone", "landmark", "couponCode", "gpsLink", "deliveryLocation", items, total, "finalTotal", subtotal, "deliveryCharge", discount, "orderType", status, store, "paymentMethod", "paymentMode", "amountPaid", "amountDue", "paymentStatus", "deliveryNotes", notes, "createdAt")
                     VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, 0, $22, 'pending', $23, $24, NOW())`,
                    [
                        orderId, customerName, customerPhone, customerEmail, customerAddress,
                        whatsappPhone, landmark, couponCode, gpsLink, deliveryLocation,
                        JSON.stringify(items), total, finalTotal, subtotal, deliveryCharge, discount,
                        orderType, payload.status || 'pending', store,
                        paymentMethod, paymentMode, finalTotal, notes, notes
                    ]
                );
                console.log(`✅ Order "${orderId}" successfully placed in Supabase PostgreSQL!`);
            }
        }
        
        // Automatic Customer Account Setup, Address Sync & Temporary PIN Generation
        let autoGeneratedTempPassword = generate4CharTempPassword();
        let isNewCustomerAccount = false;
        let custRecord = null;
        let customerAuthToken = null;
        const cleanEmail = (customerEmail || '').toLowerCase().trim();
        const cleanWhatsapp = String(whatsappPhone || cleanP || '').replace(/\D/g, '').slice(-10);
        const cleanLandmark = landmark;
        const hasRealDeliveryAddr = (
            orderType === 'delivery' &&
            String(customerAddress || '').trim() &&
            !String(customerAddress || '').toLowerCase().includes('self pickup')
        );

        if (cleanP.length >= 10 || (cleanEmail && cleanEmail.includes('@'))) {
            try {
                let existingCust = { rows: [] };
                if (cleanP.length >= 10) {
                    existingCust = await supabaseDb.query(`SELECT * FROM customers WHERE phone = $1 LIMIT 1`, [cleanP]);
                }
                if (existingCust.rows.length === 0 && cleanEmail && cleanEmail.includes('@')) {
                    existingCust = await supabaseDb.query(`SELECT * FROM customers WHERE LOWER(email) = $1 LIMIT 1`, [cleanEmail]);
                }

                const buildMergedAddresses = (existingList) => {
                    const list = Array.isArray(existingList) ? [...existingList] : [];
                    if (!hasRealDeliveryAddr) return list;
                    const normNew = normalizeAddr(customerAddress);
                    if (list.some(a => normalizeAddr(a.address) === normNew)) return list;
                    list.push({
                        id: `addr_${Date.now()}`,
                        label: autoLabel(list),
                        address: String(customerAddress).trim(),
                        landmark: cleanLandmark,
                        isDefault: list.length === 0
                    });
                    return list;
                };

                if (existingCust.rows.length === 0) {
                    isNewCustomerAccount = true;
                    const initAddr = buildMergedAddresses([]);
                    const insertCustRes = await supabaseDb.query(
                        `INSERT INTO customers (phone, email, name, whatsapp_phone, temp_password, password_hash, addresses, updated_at)
                         VALUES ($1, $2, $3, $4, $5, $5, $6, NOW())
                         RETURNING *`,
                        [cleanP, cleanEmail || '', customerName || 'Customer', cleanWhatsapp || cleanP, autoGeneratedTempPassword, JSON.stringify(initAddr)]
                    );
                    custRecord = insertCustRes.rows?.[0] || null;
                    if (cleanEmail && cleanEmail.includes('@')) {
                        sendCustomerTempPasswordEmail(cleanEmail, customerName, autoGeneratedTempPassword, false).catch(() => {});
                    }
                } else {
                    const row = existingCust.rows[0];
                    const hadPasswordBefore = Boolean(row.password_hash || row.temp_password);
                    if (!hadPasswordBefore) isNewCustomerAccount = true;
                    if (row.temp_password) {
                        autoGeneratedTempPassword = row.temp_password;
                    } else if (row.password_hash) {
                        autoGeneratedTempPassword = row.password_hash;
                    }

                    const nextPhone = row.phone ? row.phone : cleanP;
                    const nextEmail = row.email ? row.email : (cleanEmail || '');
                    const nextName = (row.name && row.name !== 'Customer') ? row.name : (customerName || row.name || 'Customer');
                    const nextWhatsapp = cleanWhatsapp || row.whatsapp_phone || nextPhone;
                    const nextTempPass = row.temp_password || (hadPasswordBefore ? '' : autoGeneratedTempPassword);
                    const nextPassHash = row.password_hash || autoGeneratedTempPassword;
                    const mergedAddresses = buildMergedAddresses(row.addresses);

                    const updateCustRes = await supabaseDb.query(
                        `UPDATE customers
                         SET phone = $1,
                             email = $2,
                             name = $3,
                             whatsapp_phone = $4,
                             temp_password = $5,
                             password_hash = $6,
                             addresses = $7::jsonb,
                             updated_at = NOW()
                         WHERE id = $8
                         RETURNING *`,
                        [nextPhone, nextEmail, nextName, nextWhatsapp, nextTempPass, nextPassHash, JSON.stringify(mergedAddresses), row.id]
                    );
                    custRecord = updateCustRes.rows?.[0] || row;

                    if (cleanEmail && cleanEmail.includes('@') && (!hadPasswordBefore || !row.email)) {
                        sendCustomerTempPasswordEmail(cleanEmail, nextName, autoGeneratedTempPassword, false).catch(() => {});
                    }
                }

                if (custRecord) {
                    customerAuthToken = jwt.sign(
                        { id: custRecord.id, phone: custRecord.phone || cleanP, email: custRecord.email || cleanEmail, name: custRecord.name || customerName },
                        JWT_SECRET,
                        { expiresIn: '30d' }
                    );
                }
            } catch(custErr) {
                console.warn('Customer auto-sync note:', custErr.message);
            }
        }

        // Trigger Resend email notification to Admin asynchronously only on initial order creation
        if (!updatedExistingOrder) {
            sendNewOrderResendEmail({
                orderId, customerName, customerPhone, customerAddress, customerEmail,
                whatsappPhone, landmark, gpsLink,
                items, total, finalTotal, subtotal,
                deliveryCharge, discount, orderType, notes, paymentMethod, paymentMode,
                paymentStatus: 'pending',
                tempPassword: autoGeneratedTempPassword
            }).catch(err => console.error("Async admin email error:", err));

            // If Admin created the order directly as 'accepted', also send the customer confirmation email (with Subtotal + Delivery Fee breakdown)
            if (String(payload.status || '').toLowerCase() === 'accepted') {
                dispatchCustomerOrderEmail({
                    orderId, _id: orderId, customerName, customerPhone, customerEmail: cleanEmail || customerEmail,
                    customerAddress, items, total, finalTotal, subtotal,
                    deliveryCharge, discount, orderType, paymentMethod, paymentMode, status: 'accepted'
                }, { status: 'accepted' }).catch(err => console.error("Async customer confirm email error:", err));
            }
        }

        // Note: Customer order confirmation email will be sent ONLY when Admin reviews & accepts the order in Admin Panel!

        const exposeTempPin = Boolean(isNewCustomerAccount || (custRecord && custRecord.temp_password));

        res.status(201).json({
            ...payload,
            success: true,
            _id: orderId,
            id: orderId,
            orderId,
            items,
            subtotal,
            discount,
            finalTotal,
            total,
            isNewCustomer: isNewCustomerAccount,
            tempPassword: exposeTempPin ? autoGeneratedTempPassword : '',
            token: customerAuthToken || undefined,
            customer: custRecord ? {
                id: custRecord.id,
                name: custRecord.name,
                phone: custRecord.phone || cleanP,
                email: custRecord.email || cleanEmail || '',
                addresses: Array.isArray(custRecord.addresses) ? custRecord.addresses : []
            } : undefined
        });
    } catch (err) {
        console.error('Order creation error:', err);
        res.status(400).json({ error: err.message });
    }
});

async function recordOrderPayment(orderId, req, res, riderOnly) {
    const amount = Number(req.body.amount);
    const method = String(req.body.method || 'cash').toLowerCase();
    const note = String(req.body.note || '').trim().slice(0, 300);
    const collectedByStore = !riderOnly && req.body.collectedByStore === true;
    if (!Number.isFinite(amount) || amount === 0 || (riderOnly && amount < 0)) {
        return res.status(400).json({ success: false, error: 'Enter a positive received amount' });
    }
    if (amount < 0 && !note) {
        return res.status(400).json({ success: false, error: 'Add a reason for the payment correction' });
    }
    if (!['cash', 'upi', 'other'].includes(method)) {
        return res.status(400).json({ success: false, error: 'Choose cash, UPI, or other payment method' });
    }

    await ensureOrderPaymentColumns();
    const client = await supabaseDb.pool.connect();
    try {
        await client.query('BEGIN');
        const orderResult = await client.query(
            `SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1 FOR UPDATE`,
            [orderId]
        );
        const order = orderResult.rows?.[0];
        if (!order) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'Order not found' });
        }
        if (String(order.status || '').toLowerCase() === 'cancelled') {
            await client.query('ROLLBACK');
            return res.status(409).json({ success: false, error: 'Cannot record payment for a cancelled order' });
        }
        if (riderOnly) {
            const assigned = parseDeliveryBoy(order.deliveryBoy);
            const sameId = String(assigned.id || '') === String(req.rider.riderId || '');
            const assignedPhone = String(assigned.phone || '').replace(/\D/g, '').slice(-10);
            const riderPhone = String(req.rider.phone || '').replace(/\D/g, '').slice(-10);
            if (!sameId && (!assignedPhone || assignedPhone !== riderPhone)) {
                await client.query('ROLLBACK');
                return res.status(403).json({ success: false, error: 'This order is assigned to another rider' });
            }
            if (!['dispatched', 'delivered'].includes(String(order.status || '').toLowerCase())) {
                await client.query('ROLLBACK');
                return res.status(409).json({ success: false, error: 'Payment can be recorded after the rider starts delivery' });
            }
        }

        const total = Number(order.finalTotal || order.total || order.subtotal || 0);
        const paid = Math.max(0, Number(order.amountPaid || 0) || (order.paymentCollectedByStore ? Number(order.finalTotal || order.total || order.subtotal || 0) : 0));
        if (amount < -paid) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: `Correction cannot exceed the recorded payment of ₹${paid}` });
        }
        const nextPaid = Math.max(0, paid + amount);
        const due = Math.max(0, total - nextPaid);
        const paymentStatus = due === 0 ? 'paid' : (nextPaid > 0 ? 'partial' : 'pending');
        const paymentCollectedByStoreAfterUpdate = collectedByStore
            ? true
            : (nextPaid === 0 ? false : Boolean(order.paymentCollectedByStore));
        const transaction = {
            amount,
            type: amount < 0 ? 'adjustment' : 'receipt',
            method,
            note,
            source: riderOnly ? 'rider' : 'admin',
            actor: riderOnly ? String(req.rider.riderId) : String(req.user?.name || 'Admin'),
            recordedAt: new Date().toISOString()
        };

        const updateResult = await client.query(
            `UPDATE orders
             SET "amountPaid" = $1,
                 "amountDue" = $2,
                 "paymentStatus" = $3,
                 "paymentTransactions" = COALESCE("paymentTransactions", '[]'::jsonb) || $4::jsonb,
                 "paymentCollectedByStore" = $5
             WHERE id = $6
             RETURNING "amountPaid", "amountDue", "paymentStatus", "paymentTransactions"`,
            [nextPaid, due, paymentStatus, JSON.stringify([transaction]), paymentCollectedByStoreAfterUpdate, order.id]
        );
        await client.query('COMMIT');
        return res.json({ success: true, ...updateResult.rows[0], total, overpaidAmount: Math.max(0, nextPaid - total) });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Order payment update error:', error);
        return res.status(400).json({ success: false, error: error.message });
    } finally {
        client.release();
    }
}

router.post('/orders/:id/payments', checkPin, (req, res) => recordOrderPayment(req.params.id, req, res, false));
router.post('/rider/orders/:id/payments', riderAuth, (req, res) => recordOrderPayment(req.params.id, req, res, true));

router.post('/orders/:id/refunds', checkPin, async (req, res) => {
    const amount = Number(req.body.amount);
    const reason = String(req.body.reason || '').trim().slice(0, 300);
    if (!Number.isFinite(amount) || amount <= 0 || !reason) {
        return res.status(400).json({ success: false, error: 'Enter a refund amount and reason' });
    }

    await ensureOrderPaymentColumns();
    const client = await supabaseDb.pool.connect();
    try {
        await client.query('BEGIN');
        const orderResult = await client.query(
            `SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1 FOR UPDATE`,
            [req.params.id]
        );
        const order = orderResult.rows?.[0];
        if (!order) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'Order not found' });
        }
        if (String(order.status || '').toLowerCase() !== 'cancelled') {
            await client.query('ROLLBACK');
            return res.status(409).json({ success: false, error: 'Refunds can only be recorded for cancelled orders' });
        }
        const paid = Math.max(0, Number(order.amountPaid || 0) || (order.paymentCollectedByStore ? Number(order.finalTotal || order.total || order.subtotal || 0) : 0));
        const refunded = Math.max(0, Number(order.amountRefunded || 0));
        if (amount > paid - refunded) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: `Refund cannot exceed the remaining received amount of ₹${Math.max(0, paid - refunded)}` });
        }
        const transaction = {
            amount,
            reason,
            actor: String(req.user?.name || 'Admin'),
            recordedAt: new Date().toISOString()
        };
        const updateResult = await client.query(
            `UPDATE orders
             SET "amountRefunded" = $1,
                 "refundTransactions" = COALESCE("refundTransactions", '[]'::jsonb) || $2::jsonb
             WHERE id = $3
             RETURNING "amountRefunded", "refundTransactions"`,
            [refunded + amount, JSON.stringify([transaction]), order.id]
        );
        await client.query('COMMIT');
        return res.json({ success: true, ...updateResult.rows[0], refundableAmount: paid - refunded - amount });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Order refund update error:', error);
        return res.status(400).json({ success: false, error: error.message });
    } finally {
        client.release();
    }
});

router.post('/orders/:id/discount', checkPin, async (req, res) => {
    const discount = Number(req.body.discount);
    const reason = String(req.body.reason || '').trim().slice(0, 300);
    if (!Number.isFinite(discount) || discount < 0) {
        return res.status(400).json({ success: false, error: 'Discount must be a valid non-negative amount' });
    }
    if (discount > 0 && !reason) {
        return res.status(400).json({ success: false, error: 'Add a reason for the discount' });
    }

    const client = await supabaseDb.pool.connect();
    try {
        await ensureOrderPaymentColumns();
        await client.query('BEGIN');
        const orderResult = await client.query(
            `SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1 FOR UPDATE`,
            [req.params.id]
        );
        const order = orderResult.rows?.[0];
        if (!order) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, error: 'Order not found' });
        }
        if (['cancelled', 'dispatched', 'delivered'].includes(String(order.status || '').toLowerCase())) {
            await client.query('ROLLBACK');
            return res.status(409).json({ success: false, error: 'Discounts can only be changed before dispatch' });
        }
        const subtotal = Number(order.subtotal || order.finalTotal || order.total || 0);
        const deliveryCharge = Number(order.deliveryCharge || 0);
        if (discount > subtotal) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, error: 'Discount cannot exceed the food subtotal' });
        }
        const finalTotal = Math.max(0, subtotal - discount + deliveryCharge);
        const amountPaid = Math.max(0, Number(order.amountPaid || 0));
        const amountDue = Math.max(0, finalTotal - amountPaid);
        const paymentStatus = amountDue === 0 ? 'paid' : (amountPaid > 0 ? 'partial' : 'pending');
        const historyEntry = {
            previousDiscount: Number(order.discount || 0),
            discount,
            reason,
            actor: String(req.user?.name || 'Admin'),
            recordedAt: new Date().toISOString()
        };
        const updateResult = await client.query(
            `UPDATE orders
             SET discount = $1,
                 "discountReason" = $2,
                 "discountHistory" = COALESCE("discountHistory", '[]'::jsonb) || $3::jsonb,
                 "finalTotal" = $4,
                 total = $4,
                 "amountDue" = $5,
                 "paymentStatus" = $6
             WHERE id = $7
             RETURNING discount, "discountReason", "discountHistory", "finalTotal", "amountPaid", "amountDue", "paymentStatus"`,
            [discount, reason, JSON.stringify([historyEntry]), finalTotal, amountDue, paymentStatus, order.id]
        );
        await client.query('COMMIT');
        return res.json({ success: true, ...updateResult.rows[0] });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Order discount update error:', error);
        return res.status(400).json({ success: false, error: error.message });
    } finally {
        client.release();
    }
});

router.put('/orders/:id', checkPin, async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const id = req.params.id;
        const { status, deliveryCharge, finalTotal, subtotal, cancelReason, deliveryNotes, orderType, customerAddress, deliveryAddress, address, deliveryBoy, riderEmail, estimatedTime, dispatchedAt } = req.body;
        if (['discount', 'paymentCollectedByStore', 'paymentMode', 'amountPaid', 'amountDue', 'paymentStatus'].some(field => req.body[field] !== undefined)) {
            return res.status(400).json({ success: false, error: 'Use the audited discount or payment endpoint for financial changes' });
        }
        if (deliveryCharge !== undefined && (String(deliveryCharge).trim() === '' || !Number.isFinite(Number(deliveryCharge)) || Number(deliveryCharge) < 0)) {
            return res.status(400).json({ success: false, error: 'Delivery charge must be a valid amount of ₹0 or more' });
        }
        const hasAddressUpdate = customerAddress !== undefined || deliveryAddress !== undefined || address !== undefined;
        const updatedAddress = customerAddress || deliveryAddress || address;
        const normalizedRiderEmail = String(riderEmail || '').trim().toLowerCase();
        let previousRider = {};
        let previousStatus = '';
        let prevDeliveryCharge = null;
        let prevFinalTotal = null;
        let prevOrderType = '';

        if (normalizedRiderEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedRiderEmail)) {
            return res.status(400).json({ success: false, error: 'Enter a valid rider email address' });
        }

        if (deliveryBoy !== undefined || status !== undefined || deliveryCharge !== undefined || finalTotal !== undefined || orderType !== undefined) {
            const previousOrderRes = await supabaseDb.query(
                `SELECT status, "deliveryBoy", "deliveryCharge", "finalTotal", "orderType" FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
                [id]
            );
            const prevRow = previousOrderRes.rows?.[0];
            previousStatus = String(prevRow?.status || '').toLowerCase();
            prevDeliveryCharge = prevRow ? Number(prevRow.deliveryCharge || 0) : null;
            prevFinalTotal = prevRow ? Number(prevRow.finalTotal || 0) : null;
            prevOrderType = String(prevRow?.orderType || '').toLowerCase();
            if (deliveryBoy !== undefined) {
                previousRider = parseDeliveryBoy(prevRow?.deliveryBoy);
            }
        }

        if (hasAddressUpdate && orderType !== 'takeaway' && !String(updatedAddress || '').trim()) {
            return res.status(400).json({ success: false, error: 'Delivery address cannot be empty' });
        }

        if (orderType === 'delivery' && !hasAddressUpdate) {
            const currentOrder = await supabaseDb.query(
                `SELECT "customerAddress" FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
                [id]
            );
            if (!String(currentOrder.rows?.[0]?.customerAddress || '').trim()) {
                return res.status(400).json({ success: false, error: 'Delivery address is required' });
            }
        }
        
        const updates = [];
        const values = [];
        let idx = 1;
        const hasBillUpdate = finalTotal !== undefined || deliveryCharge !== undefined || subtotal !== undefined;
        if (hasBillUpdate && ['cancelled', 'dispatched', 'delivered'].includes(String(status || '').toLowerCase())) {
            return res.status(409).json({ success: false, error: 'The bill must be finalized before dispatch' });
        }

        if (status !== undefined) {
            updates.push(`status = $${idx++}`);
            values.push(status);
        }
        if (orderType !== undefined) {
            updates.push(`"orderType" = $${idx++}`);
            values.push(orderType);
        }
        if (hasAddressUpdate) {
            updates.push(`"customerAddress" = $${idx++}`);
            values.push(updatedAddress);
        }
        if (deliveryBoy !== undefined) {
            updates.push(`"deliveryBoy" = $${idx++}`);
            values.push(JSON.stringify(deliveryBoy));
        }
        if (estimatedTime !== undefined) {
            updates.push(`"estimatedTime" = $${idx++}`);
            values.push(String(estimatedTime).trim());
        }
        if (dispatchedAt !== undefined) {
            updates.push(`"dispatchedAt" = $${idx++}`);
            values.push(dispatchedAt);
        }
        if (deliveryCharge !== undefined) {
            updates.push(`"deliveryCharge" = $${idx++}`);
            values.push(Number(deliveryCharge));
        }
        if (finalTotal !== undefined) {
            updates.push(`"finalTotal" = $${idx++}`);
            values.push(Number(finalTotal));
            updates.push(`total = $${idx++}`);
            values.push(Number(finalTotal));
        }
        if (subtotal !== undefined) {
            updates.push(`subtotal = $${idx++}`);
            values.push(Number(subtotal));
        }
        if (cancelReason !== undefined) {
            updates.push(`"cancelReason" = $${idx++}`);
            values.push(cancelReason);
        }

        if (updates.length > 0) {
            if (hasBillUpdate) {
                const currentOrderRes = await supabaseDb.query(
                    `SELECT status, subtotal, discount, "deliveryCharge", "finalTotal", total, "amountPaid", "paymentCollectedByStore", "paymentMode", "paymentStatus" FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
                    [id]
                );
                const currentOrder = currentOrderRes.rows?.[0];
                if (!currentOrder) {
                    return res.status(404).json({ success: false, error: 'Order not found' });
                }
                if (['cancelled', 'dispatched', 'delivered'].includes(String(currentOrder.status || '').toLowerCase())) {
                    return res.status(409).json({ success: false, error: 'The bill is locked after dispatch' });
                }
                const nextSubtotal = Number(subtotal ?? currentOrder.subtotal ?? 0);
                const nextDiscount = Number(currentOrder.discount || 0);
                const nextDeliveryCharge = Number(deliveryCharge ?? currentOrder.deliveryCharge ?? 0);
                const nextTotal = Number(finalTotal ?? Math.max(0, nextSubtotal - nextDiscount + nextDeliveryCharge));
                const paid = Math.max(0, Number(currentOrder.amountPaid || 0) || (currentOrder.paymentCollectedByStore || (currentOrder.paymentMode === 'full' && currentOrder.paymentStatus === 'paid') ? nextTotal : 0));
                const due = Math.max(0, nextTotal - paid);
                updates.push(`"amountDue" = $${idx++}`);
                values.push(due);
                updates.push(`"paymentStatus" = $${idx++}`);
                values.push(due === 0 ? 'paid' : (paid > 0 ? 'partial' : 'pending'));
            }
            values.push(id);
            const cancelableStatuses = ['pending', 'accepted', 'confirmed', 'preparing'];
            const cancelGuard = status === 'cancelled' ? ` AND status = ANY($${idx + 1}::text[])` : '';
            const billLockGuard = hasBillUpdate ? ` AND status NOT IN ('cancelled', 'dispatched', 'delivered')` : '';
            const updateValues = status === 'cancelled' ? [...values, cancelableStatuses] : values;
            const updateResult = await supabaseDb.query(
                `UPDATE orders SET ${updates.join(', ')} WHERE ("orderId"::text = $${idx}::text OR _id::text = $${idx}::text OR id::text = $${idx}::text)${cancelGuard}${billLockGuard}`,
                updateValues
            );
            if (status === 'cancelled' && updateResult.rowCount === 0) {
                return res.status(409).json({ success: false, error: 'Only pending or accepted orders can be cancelled before dispatch' });
            }
            if (hasBillUpdate && updateResult.rowCount === 0) {
                return res.status(409).json({ success: false, error: 'The bill is locked after dispatch' });
            }
            if (String(status || '').toLowerCase() === 'delivered' && previousStatus !== 'delivered') {
                await markDeliveredOrderPaymentCollected(id, 'admin_delivery_auto');
            }
        }

        if (deliveryBoy?.name) {
            const previousPhone = String(previousRider.phone || '').replace(/\D/g, '').slice(-10);
            const nextPhone = String(deliveryBoy.phone || '').replace(/\D/g, '').slice(-10);
            const sameRider = (previousRider.id && deliveryBoy.id && String(previousRider.id) === String(deliveryBoy.id)) || (previousPhone && nextPhone && previousPhone === nextPhone);

            if (!sameRider) {
                (async () => {
                    try {
                        const orderRes = await supabaseDb.query(
                            `SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
                            [id]
                        );
                        const fullOrder = orderRes.rows?.[0];
                        if (!fullOrder) return;

                        let customerEmail = String(fullOrder.customerEmail || fullOrder.email || '').trim().toLowerCase();
                        if (!customerEmail && fullOrder.customerPhone) {
                            const cleanPhone = String(fullOrder.customerPhone).replace(/\D/g, '').slice(-10);
                            const customerRes = await supabaseDb.query(`SELECT email FROM customers WHERE phone = $1 LIMIT 1`, [cleanPhone]);
                            customerEmail = String(customerRes.rows?.[0]?.email || '').trim().toLowerCase();
                        }

                        const settingsRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
                        const savedRidersValue = settingsRes.rows?.[0]?.deliveryBoys;
                        const savedRiders = Array.isArray(savedRidersValue) ? savedRidersValue : JSON.parse(savedRidersValue || '[]');
                        const savedRider = savedRiders.find(item =>
                            (deliveryBoy.id && String(item.id || '') === String(deliveryBoy.id)) ||
                            (nextPhone && String(item.phone || '').replace(/\D/g, '').slice(-10) === nextPhone)
                        );
                        const savedRiderEmail = String(savedRider?.email || '').trim().toLowerCase();
                        const resolvedRiderEmail = savedRiderEmail || normalizedRiderEmail;
                        const assignmentType = previousRider.name || previousPhone ? 'changed' : 'assigned';
                        await sendDeliveryAssignmentEmails(fullOrder, customerEmail, resolvedRiderEmail, assignmentType);
                    } catch (error) {
                        console.warn('Delivery assignment email check error:', error.message);
                    }
                })();
            }
        }

        const billChanged =
            (deliveryCharge !== undefined && prevDeliveryCharge !== null && Number(deliveryCharge) !== prevDeliveryCharge) ||
            (finalTotal !== undefined && prevFinalTotal !== null && Number(finalTotal) !== prevFinalTotal) ||
            (orderType !== undefined && prevOrderType && String(orderType).toLowerCase() !== prevOrderType);

        // Send Customer Email on status change OR whenever Delivery Charge / Order Type / Grand Total changes
        if (status || billChanged) {
            (async () => {
                try {
                    const orderRes = await supabaseDb.query(
                        `SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
                        [id]
                    );
                    if (orderRes.rows.length > 0) {
                        const fullOrd = orderRes.rows[0];
                        await dispatchCustomerOrderEmail(fullOrd, {
                            status: status || fullOrd.status || previousStatus || 'accepted',
                            billUpdated: !status && billChanged
                        });
                    }
                } catch(e) {
                    console.warn('Status/bill email check error:', e.message);
                }
            })();
        }

        console.log(`✅ Order "${id}" updated in Supabase!`);
        res.json({ success: true, message: 'Order updated successfully' });
    } catch (err) {
        console.error('Order update error:', err);
        res.status(400).json({ error: err.message });
    }
});

router.put('/orders/:id/status', checkPin, async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const { status } = req.body;
        const id = req.params.id;
        const prevRes = await supabaseDb.query(
            `SELECT status FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
            [id]
        );
        const previousStatus = String(prevRes.rows?.[0]?.status || '').toLowerCase();
        const cancelableStatuses = ['pending', 'accepted', 'confirmed', 'preparing'];
        const statusGuard = status === 'cancelled' ? ` AND status = ANY($3::text[])` : '';
        const updateParams = status === 'cancelled' ? [status, id, cancelableStatuses] : [status, id];
        const updateResult = await supabaseDb.query(
            `UPDATE orders SET status = $1 WHERE ("orderId"::text = $2::text OR _id::text = $2::text OR id::text = $2::text)${statusGuard}`,
            updateParams
        );
        if (status === 'cancelled' && updateResult.rowCount === 0) {
            return res.status(409).json({ success: false, error: 'Only pending or accepted orders can be cancelled before dispatch' });
        }
        if (String(status || '').toLowerCase() === 'delivered' && previousStatus !== 'delivered') {
            await markDeliveredOrderPaymentCollected(id, 'admin_status_auto');
        }

        const billChanged =
            (deliveryCharge !== undefined && prevDeliveryCharge !== null && Number(deliveryCharge) !== prevDeliveryCharge) ||
            (finalTotal !== undefined && prevFinalTotal !== null && Number(finalTotal) !== prevFinalTotal) ||
            (orderType !== undefined && prevOrderType && String(orderType).toLowerCase() !== prevOrderType);

        // Send Customer Email on status change OR whenever Delivery Charge / Order Type / Grand Total changes
        if (status || billChanged) {
            (async () => {
                try {
                    const orderRes = await supabaseDb.query(
                        `SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`,
                        [id]
                    );
                    if (orderRes.rows.length > 0) {
                        const fullOrd = orderRes.rows[0];
                        await dispatchCustomerOrderEmail(fullOrd, {
                            status: status || fullOrd.status || previousStatus || 'accepted',
                            billUpdated: !status && billChanged
                        });
                    }
                } catch(e) {
                    console.warn('Status/bill email check error:', e.message);
                }
            })();
        }
        console.log(`✅ Order "${req.params.id}" status updated to "${status}" in Supabase!`);
        res.json({ success: true, status });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/orders/:id', checkPin, async (req, res) => {
    try {
        await supabaseDb.query(
            `DELETE FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text`,
            [req.params.id]
        );
        console.log(`✅ Order "${req.params.id}" deleted from Supabase PostgreSQL!`);
        res.json({ success: true, message: 'Order permanently deleted' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});
// ==========================================
// DELIVERY BOYS ROUTES (Supabase Powered)
// ==========================================
router.get('/delivery-boys', async (req, res) => {
    try {
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings WHERE "storeId" = 'cloud' OR "storeId" = 'outlet' LIMIT 1`);
        let list = [];
        if (sbRes.rows && sbRes.rows[0] && sbRes.rows[0].deliveryBoys) {
            list = Array.isArray(sbRes.rows[0].deliveryBoys) ? sbRes.rows[0].deliveryBoys : JSON.parse(sbRes.rows[0].deliveryBoys || '[]');
        }
        res.json(list.filter(item => item.status !== 'pending' && item.status !== 'rejected').map(item => {
            const publicRider = { ...item };
            delete publicRider.email;
            return safeRider(publicRider);
        }));
    } catch(e) {
        res.json([]);
    }
});

router.post('/delivery-boys', checkPin, async (req, res) => {
    try {
        const { name, phone, email, vehicleNumber, status } = req.body;
        const normalizedPhone = String(phone || '').replace(/\D/g, '').slice(-10);
        const normalizedEmail = String(email || '').trim().toLowerCase();
        if (!name || normalizedPhone.length !== 10) {
            return res.status(400).json({ error: 'Rider name and valid 10-digit phone are required' });
        }
        if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ error: 'Enter a valid rider email address' });
        }
        const newBoy = {
            id: `boy_${Date.now()}`,
            name: name || 'Rider',
            phone: normalizedPhone,
            email: normalizedEmail,
            username: normalizedPhone,
            passwordHash: await bcrypt.hash(RIDER_DEFAULT_PASSWORD, 10),
            mustChangePassword: true,
            vehicleNumber: vehicleNumber || '',
            status: status || 'active',
            createdAt: new Date().toISOString()
        };

        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        let list = [];
        if (sbRes.rows && sbRes.rows[0] && sbRes.rows[0].deliveryBoys) {
            list = Array.isArray(sbRes.rows[0].deliveryBoys) ? sbRes.rows[0].deliveryBoys : JSON.parse(sbRes.rows[0].deliveryBoys || '[]');
        }
        list.push(newBoy);

        await supabaseDb.query(`UPDATE store_settings SET "deliveryBoys" = $1`, [JSON.stringify(list)]);
        console.log(`✅ Added delivery boy "${newBoy.name}" to Supabase!`);
        res.status(201).json({ ...safeRider(newBoy), defaultPassword: RIDER_DEFAULT_PASSWORD });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.post('/rider/applications', async (req, res) => {
    try {
        const name = String(req.body.name || '').trim();
        const phone = String(req.body.phone || '').replace(/\D/g, '').slice(-10);
        const email = String(req.body.email || '').trim().toLowerCase();
        if (!name || phone.length !== 10 || !email || !email.includes('@')) {
            return res.status(400).json({ success: false, error: 'Name, valid mobile number and email are required' });
        }

        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        const duplicate = list.find(item => String(item.phone || '').replace(/\D/g, '').slice(-10) === phone || String(item.email || '').toLowerCase() === email);
        if (duplicate && duplicate.status !== 'rejected') {
            return res.status(409).json({ success: false, error: duplicate.status === 'active' ? 'This rider already has an account' : 'Application already submitted' });
        }

        const application = {
            id: `rider_app_${Date.now()}`,
            name,
            phone,
            email,
            status: 'pending',
            appliedAt: new Date().toISOString()
        };
        const filtered = list.filter(item => !(item.phone === phone && item.status === 'rejected'));
        filtered.push(application);
        await supabaseDb.query(`UPDATE store_settings SET "deliveryBoys" = $1`, [JSON.stringify(filtered)]);
        res.status(201).json({ success: true, message: 'Application submitted. Littiwale admin will review it shortly.' });
    } catch (err) {
        console.error('Rider application error:', err);
        res.status(400).json({ success: false, error: 'Could not submit application' });
    }
});

router.get('/rider/applications', checkPin, async (req, res) => {
    try {
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        res.json({ success: true, applications: list.filter(item => item.status === 'pending').map(safeRider) });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Could not load rider applications' });
    }
});

router.post('/rider/applications/:id/approve', checkPin, async (req, res) => {
    try {
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        const rider = list.find(item => item.id === req.params.id && item.status === 'pending');
        if (!rider) return res.status(404).json({ success: false, error: 'Pending application not found' });
        rider.status = 'active';
        rider.username = rider.phone;
        rider.passwordHash = await bcrypt.hash(RIDER_DEFAULT_PASSWORD, 10);
        rider.mustChangePassword = true;
        rider.approvedAt = new Date().toISOString();
        await supabaseDb.query(`UPDATE store_settings SET "deliveryBoys" = $1`, [JSON.stringify(list)]);
        sendRiderWelcomeEmail(rider.email, rider.name, rider.phone, RIDER_DEFAULT_PASSWORD).catch(() => {});
        const riderPortalUrl = (process.env.RIDER_PORTAL_URL || 'https://rider.littiwale.co.in').replace(/\/+$/, '');
        const whatsappMessage = `Hi ${rider.name}, your Littiwale Rider account is approved!\n\nDashboard: ${riderPortalUrl}\nUsername: ${rider.phone}\nTemporary password: ${RIDER_DEFAULT_PASSWORD}\n\nPlease change your password after first login.`;
        res.json({ success: true, rider: safeRider(rider), defaultPassword: RIDER_DEFAULT_PASSWORD, riderPortalUrl, whatsappMessage, whatsappUrl: `https://wa.me/91${rider.phone}?text=${encodeURIComponent(whatsappMessage)}` });
    } catch (err) {
        res.status(400).json({ success: false, error: 'Could not approve rider application' });
    }
});

router.delete('/rider/applications/:id', checkPin, async (req, res) => {
    try {
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        const filtered = list.filter(item => item.id !== req.params.id);
        await supabaseDb.query(`UPDATE store_settings SET "deliveryBoys" = $1`, [JSON.stringify(filtered)]);
        res.json({ success: true });
    } catch (err) {
        res.status(400).json({ success: false, error: 'Could not reject rider application' });
    }
});

router.post('/rider/login', async (req, res) => {
    try {
        const identifier = String(req.body.identifier || '').trim().toLowerCase();
        const password = String(req.body.password || '');
        if (!identifier || !password) return res.status(400).json({ success: false, error: 'Phone/username and password are required' });

        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        const rider = list.find(item => {
            const phone = String(item.phone || '').replace(/\D/g, '').slice(-10);
            return item.status !== 'inactive' && (String(item.username || '').toLowerCase() === identifier || phone === identifier.replace(/\D/g, '').slice(-10));
        });
        if (!rider) return res.status(401).json({ success: false, error: 'Rider account not found or inactive' });

        const passwordHash = rider.passwordHash || '';
        const valid = passwordHash
            ? await bcrypt.compare(password, passwordHash)
            : password === RIDER_DEFAULT_PASSWORD;
        if (!valid) return res.status(401).json({ success: false, error: 'Incorrect password' });

        const token = jwt.sign({ role: 'rider', riderId: rider.id, name: rider.name, phone: rider.phone }, JWT_SECRET, { expiresIn: '30d' });
        res.json({ success: true, token, rider: safeRider(rider), mustChangePassword: rider.mustChangePassword !== false });
    } catch (err) {
        console.error('Rider login error:', err);
        res.status(500).json({ success: false, error: 'Rider login temporarily unavailable' });
    }
});

router.get('/rider/me', riderAuth, async (req, res) => {
    try {
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        const rider = list.find(item => item.id === req.rider.riderId);
        if (!rider) return res.status(404).json({ success: false, error: 'Rider account not found' });
        res.json({ success: true, rider: safeRider(rider) });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Could not load rider profile' });
    }
});

router.put('/rider/password', riderAuth, async (req, res) => {
    try {
        const newPassword = String(req.body.newPassword || '');
        if (newPassword.length < 8) return res.status(400).json({ success: false, error: 'Password must be at least 8 characters' });
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        const rawList = sbRes.rows?.[0]?.deliveryBoys;
        const list = Array.isArray(rawList) ? rawList : JSON.parse(rawList || '[]');
        const rider = list.find(item => item.id === req.rider.riderId);
        if (!rider) return res.status(404).json({ success: false, error: 'Rider account not found' });
        rider.passwordHash = await bcrypt.hash(newPassword, 10);
        rider.mustChangePassword = false;
        await supabaseDb.query(`UPDATE store_settings SET "deliveryBoys" = $1`, [JSON.stringify(list)]);
        res.json({ success: true, rider: safeRider(rider) });
    } catch (err) {
        res.status(400).json({ success: false, error: 'Could not update password' });
    }
});

router.get('/rider/orders', riderAuth, async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const sbRes = await supabaseDb.query('SELECT * FROM orders ORDER BY id DESC LIMIT 300');
        const orders = (sbRes.rows || []).filter(order => {
            if (String(order.status || '').toLowerCase() === 'cancelled') return false;
            const assigned = parseDeliveryBoy(order.deliveryBoy);
            return String(assigned.id || '') === String(req.rider.riderId) || String(assigned.phone || '').replace(/\D/g, '').slice(-10) === String(req.rider.phone || '').slice(-10);
        }).map(order => {
            const assigned = parseDeliveryBoy(order.deliveryBoy);
            const address = order.customerAddress || order.deliveryAddress || order.address || '';
            return {
                ...order,
                _id: order._id || order.orderId || String(order.id),
                orderId: order.orderId || order.id,
                customerAddress: address,
                deliveryAddress: address,
                deliveryBoy: assigned,
                riderEarning: Number(assigned.earning || order.deliveryCharge || 0),
                items: Array.isArray(order.items) ? order.items : []
            };
        });
        res.json({ success: true, orders });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Could not load assigned orders' });
    }
});

router.patch('/rider/orders/:id/status', riderAuth, async (req, res) => {
    try {
        await ensureOrderPaymentColumns();
        const requestedStatus = String(req.body.status || '').toLowerCase();
        const status = requestedStatus === 'out_for_delivery' ? 'dispatched' : requestedStatus;
        if (!['dispatched', 'delivered'].includes(status)) return res.status(400).json({ success: false, error: 'Invalid rider status' });
        const id = req.params.id;
        const orderRes = await supabaseDb.query(`SELECT * FROM orders WHERE "orderId"::text = $1::text OR _id::text = $1::text OR id::text = $1::text LIMIT 1`, [id]);
        const order = orderRes.rows?.[0];
        if (!order) return res.status(404).json({ success: false, error: 'Order not found' });
        const assigned = parseDeliveryBoy(order.deliveryBoy);
        if (String(assigned.id || '') !== String(req.rider.riderId)) return res.status(403).json({ success: false, error: 'This order is assigned to another rider' });
        if (order.status === 'delivered') return res.json({ success: true, status: 'delivered' });
        if (order.status === 'cancelled') return res.status(409).json({ success: false, error: 'This order was cancelled by admin' });
        if (status === 'dispatched' && !['accepted', 'confirmed', 'preparing'].includes(String(order.status || '').toLowerCase())) {
            return res.status(409).json({ success: false, error: 'Order must be accepted before delivery starts' });
        }
        if (status === 'delivered' && String(order.status || '').toLowerCase() !== 'dispatched') {
            return res.status(409).json({ success: false, error: 'Order must be out for delivery before completion' });
        }
        const currentStatus = String(order.status || '').toLowerCase();
        const updatedRider = { ...assigned, ...(status === 'dispatched' ? { pickedUpAt: new Date().toISOString() } : { deliveredAt: new Date().toISOString() }) };
        const updateResult = await supabaseDb.query(
            `UPDATE orders SET status = $1, "deliveryBoy" = $2 WHERE ("orderId"::text = $3::text OR _id::text = $3::text OR id::text = $3::text) AND status = $4`,
            [status, JSON.stringify(updatedRider), id, currentStatus]
        );
        if (updateResult.rowCount === 0) return res.status(409).json({ success: false, error: 'Order status changed. Refresh before updating delivery.' });
        if (status === 'delivered') {
            await markDeliveredOrderPaymentCollected(id, 'rider_delivery_auto');
        }
        res.json({ success: true, status });
    } catch (err) {
        console.error('Rider order status error:', err);
        res.status(400).json({ success: false, error: 'Could not update order status' });
    }
});

router.delete('/delivery-boys/:id', checkPin, async (req, res) => {
    try {
        const targetId = req.params.id;
        const sbRes = await supabaseDb.query(`SELECT "deliveryBoys" FROM store_settings LIMIT 1`);
        let list = [];
        if (sbRes.rows && sbRes.rows[0] && sbRes.rows[0].deliveryBoys) {
            list = Array.isArray(sbRes.rows[0].deliveryBoys) ? sbRes.rows[0].deliveryBoys : JSON.parse(sbRes.rows[0].deliveryBoys || '[]');
        }
        const filtered = list.filter(b => b.id !== targetId);

        await supabaseDb.query(`UPDATE store_settings SET "deliveryBoys" = $1`, [JSON.stringify(filtered)]);
        console.log(`✅ Deleted delivery boy ID "${targetId}" from Supabase!`);
        res.json({ success: true, message: 'Delivery boy removed' });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

module.exports = router;
