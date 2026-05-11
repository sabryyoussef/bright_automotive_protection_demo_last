/** @odoo-module **/

import { Component, useRef, useState, onMounted, onWillUnmount } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { standardFieldProps } from "@web/views/fields/standard_field_props";

// Module-level constant — never touched by OWL's reactive proxy system
const TOOLS = [
    { color: "#e74c3c", label: "Scratch" },
    { color: "#e67e22", label: "Crack" },
    { color: "#3498db", label: "Chip" },
    { color: "#8e44ad", label: "Rust" },
    { color: "#27ae60", label: "Paint Defect" },
];

// Phase D-Step 3: logical drawing space (CSS px). Backing store scales with
// devicePixelRatio so retina displays render sharp; ctx transform maps the
// logical 700×400 grid to backing pixels so existing drawing code is unchanged.
const LOGICAL_W = 700;
const LOGICAL_H = 400;

const INSPECTION_VIEWS = ["top", "front", "rear", "left", "right"];

// E-Step 6: normalised-coordinate tolerance for before/after marker matching.
// Two markers with the same type and view are considered "the same damage" when
// both x_pct and y_pct differ by no more than this value.
// 0.04 ≈ 28 px on a 700 px canvas — roughly two marker radii, forgiving enough
// for natural re-placement variance without matching clearly different positions.
// Tune here; nothing else needs changing.
const DIFF_TOLERANCE = 0.04;

export class CarInspectionWidget extends Component {
    static template = "gap1_inspection.CarInspectionWidget";
    static components = {};
    static props = {
        ...standardFieldProps,
    };

    setup() {
        this.TOOLS = TOOLS;
        this.canvasRef = useRef("canvas");
        this.state = useState({
            color: TOOLS[0].color,
            currentView: "top",
            // E-Step 1: wash phase UI only ("before" | "after"). Persistence + dual storage start in E-Step 3.
            inspectionMode: "before",
            drawingMode: "freehand",
            popover: null,   // { markerId, x, y } — screen coords for popover position
        });
        this._isDrawing = false;
        this._lastPos = null;
        this._canvas = null;
        this._ctx = null;
        // E-Step 2–3: in-memory buckets (markers + per-view freehand); disk format is v3 `{ before, after }`.
        this._modeData = {
            before: { markers: [], images: {} },
            after: { markers: [], images: {} },
        };
        this._touchListenersBound = false;
        this._touchListenerOptions = { passive: false };
        this._boundTouchStart = this.onTouchStart.bind(this);
        this._boundTouchMove = this.onTouchMove.bind(this);
        this._boundTouchEnd = this.onTouchEnd.bind(this);
        this._resizeObserver = null;
        this._resizeRafId = 0;
        this._lastCssW = 0;
        this._lastDpr = 0;

        onMounted(() => {
            // Defer canvas init to stay outside OWL's render cycle
            setTimeout(() => {
                try {
                    this._canvas = this.canvasRef.el;
                    if (!this._canvas) { return; }
                    this._ctx = this._canvas.getContext("2d");
                    this._bindTouchListeners();
                    this._applyCanvasSize();
                    this._observeResize();
                    this._drawCarOutline();
                    this._loadSavedImage(true);
                } catch (e) {
                    console.error("[CarInspectionWidget] canvas init error:", e);
                }
            }, 0);
        });

        onWillUnmount(() => {
            this._unbindTouchListeners();
            if (this._resizeObserver) {
                this._resizeObserver.disconnect();
                this._resizeObserver = null;
            }
            if (this._resizeRafId) {
                cancelAnimationFrame(this._resizeRafId);
                this._resizeRafId = 0;
            }
        });
    }

    // ── Drawing ────────────────────────────────────────────────────────────

    // ── Helpers ────────────────────────────────────────────────────────────

    _rrect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y,     x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x,     y + h, x,     y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x,     y,     x + r, y);
        ctx.closePath();
    }

    _wheel(ctx, cx, cy, outerR, innerR) {
        // tyre
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.fillStyle = "#2c2c2c";
        ctx.fill();
        // rim
        ctx.beginPath();
        ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
        ctx.fillStyle = "#bdc3c7";
        ctx.fill();
        // hub
        ctx.beginPath();
        ctx.arc(cx, cy, innerR * 0.35, 0, Math.PI * 2);
        ctx.fillStyle = "#7f8c8d";
        ctx.fill();
    }

    // ── C-Step 3+4: Marker helpers ────────────────────────────────────────

    /** Map damage label → single letter code (matching physical sheet) */
    _damageCode(label) {
        const MAP = { "Scratch": "S", "Crack": "C", "Chip": "X", "Rust": "R", "Paint Defect": "P" };
        return MAP[label] || "?";
    }

    /** Place a new marker at canvas pixel (x, y) */
    _placeMarker(x, y) {
        if (!this._canvas) { return; }
        const tool = TOOLS.find(t => t.color === this.state.color) || TOOLS[0];
        const bucket = this._getCurrentModeData();
        const marker = {
            id:    this._getNextMarkerId(),
            view:  this.state.currentView,
            x, y,
            x_pct: x / LOGICAL_W,
            y_pct: y / LOGICAL_H,
            type:  tool.label.toLowerCase().replace(" ", "_"),
            color: tool.color,
            code:  this._damageCode(tool.label),
            note:  "",
        };
        bucket.markers.push(marker);
        this._redrawAll();
        this._saveData();
        return marker;
    }

    /** Redraw car outline + all markers for the current view */
    _redrawAll() {
        this._drawCarOutline();
        this._loadSavedFreehand();
        this._drawMarkers();
    }

    // ── E-Step 6: diff helpers ──────────────────────────────────────────────

    /**
     * Returns true when `afterMarker` has at least one spatial + type match in
     * the Pre-Wash ("before") bucket for the same view.
     *
     * Match criteria:
     *   - same view (enforced implicitly — we only draw current-view markers,
     *     but stored here explicitly for safety when used outside _drawMarkers)
     *   - same `type` string (e.g. "scratch", "chip")
     *   - |x_pct delta| ≤ DIFF_TOLERANCE  AND  |y_pct delta| ≤ DIFF_TOLERANCE
     */
    _hasMatchingBeforeMarker(afterMarker) {
        return this._modeData.before.markers.some(b =>
            b.view === afterMarker.view &&
            b.type === afterMarker.type &&
            Math.abs(b.x_pct - afterMarker.x_pct) <= DIFF_TOLERANCE &&
            Math.abs(b.y_pct - afterMarker.y_pct) <= DIFF_TOLERANCE
        );
    }

    /**
     * Returns true when `marker` is a genuinely new Post-Wash damage — it lives
     * in the "after" bucket and has no matching counterpart in "before".
     *
     * Always returns false in Pre-Wash mode so the overlay is never painted there.
     */
    _isNewAfterMarker(marker) {
        if (this.state.inspectionMode !== "after") { return false; }
        return !this._hasMatchingBeforeMarker(marker);
    }

    /** Draw all markers for the current view as coloured circles with letter codes */
    _drawMarkers() {
        if (!this._ctx || !this._canvas) { return; }
        const ctx = this._ctx;
        const viewMarkers = this._getCurrentModeData().markers.filter(m => m.view === this.state.currentView);
        for (const m of viewMarkers) {
            const px = m.x_pct * LOGICAL_W;
            const py = m.y_pct * LOGICAL_H;
            // outer circle
            ctx.beginPath();
            ctx.arc(px, py, 14, 0, Math.PI * 2);
            ctx.fillStyle = m.color;
            ctx.globalAlpha = 0.85;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 2;
            ctx.stroke();
            // letter code
            ctx.font = "bold 11px sans-serif";
            ctx.fillStyle = "#fff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(m.code, px, py);
            // marker ID badge (top-right)
            ctx.font = "9px sans-serif";
            ctx.fillStyle = "#333";
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
            ctx.fillText(`#${m.id}`, px + 12, py - 8);

            // E-Step 6: Post-Wash "new damage" diff overlay.
            // ctx.save/restore isolates setLineDash so it cannot bleed into
            // subsequent markers or the freehand layer.
            if (this._isNewAfterMarker(m)) {
                ctx.save();
                // dashed orange ring — radius 21 gives 7 px clearance outside the
                // filled circle (radius 14) so it's clearly distinct
                ctx.beginPath();
                ctx.arc(px, py, 21, 0, Math.PI * 2);
                ctx.strokeStyle = "#ff6600";
                ctx.lineWidth = 2.5;
                ctx.setLineDash([5, 3]);
                ctx.globalAlpha = 0.95;
                ctx.stroke();
                // "NEW" badge centred directly above the ring
                ctx.setLineDash([]);
                ctx.font = "bold 9px sans-serif";
                ctx.fillStyle = "#ff6600";
                ctx.textAlign = "center";
                ctx.textBaseline = "bottom";
                ctx.globalAlpha = 1;
                ctx.fillText("NEW", px, py - 24);
                ctx.restore();
            }
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    // ── C-Step 5: Popover / marker editing ────────────────────────────────

    /** Return the marker under canvas pixel (x, y), or null */
    _hitMarker(x, y) {
        if (!this._canvas) { return null; }
        const view = this.state.currentView;
        const HIT_R = 18;
        return this._getCurrentModeData().markers.find(m => {
            if (m.view !== view) { return false; }
            const px = m.x_pct * LOGICAL_W;
            const py = m.y_pct * LOGICAL_H;
            return Math.hypot(px - x, py - y) <= HIT_R;
        }) || null;
    }

    _openPopover(marker, screenX, screenY) {
        this.state.popover = { markerId: marker.id, x: screenX, y: screenY };
    }

    closePopover() {
        this.state.popover = null;
    }

    deleteMarker(id) {
        if (this._isCurrentModeReadonly()) { return; }   // E-Step 5
        const bucket = this._getCurrentModeData();
        bucket.markers = bucket.markers.filter(m => m.id !== id);
        this.state.popover = null;
        this._redrawAll();
        this._saveData();
    }

    updateMarkerNote(id, note) {
        if (this._isCurrentModeReadonly()) { return; }   // E-Step 5
        const m = this._getCurrentModeData().markers.find(m => m.id === id);
        if (m) { m.note = note; this._saveData(); }
    }

    updateMarkerType(id, label) {
        if (this._isCurrentModeReadonly()) { return; }   // E-Step 5
        const tool = TOOLS.find(t => t.label === label);
        if (!tool) { return; }
        const m = this._getCurrentModeData().markers.find(m => m.id === id);
        if (!m) { return; }
        m.type  = label.toLowerCase().replace(" ", "_");
        m.color = tool.color;
        m.code  = this._damageCode(label);
        this._redrawAll();
        this._saveData();
    }

    // ── Phase B-Step 5: View dispatcher ───────────────────────────────────

    _drawCarOutline() {
        const view = this.state.currentView;
        if      (view === "front") { this._drawFrontView(); }
        else if (view === "rear")  { this._drawRearView();  }
        else if (view === "left")  { this._drawSideView("left");  }
        else if (view === "right") { this._drawSideView("right"); }
        else                       { this._drawTopView(); }
    }

    // ── Phase A: Realistic proportioned top-down car drawing ───────────────

    _drawTopView() {
        const ctx = this._ctx;
        const W = LOGICAL_W;   // 700
        const H = LOGICAL_H;  // 400
        const cx = W / 2;
        const cy = H / 2;

        ctx.clearRect(0, 0, W, H);

        // ── Background grid (subtle) ──────────────────────────────────────
        ctx.strokeStyle = "#f0f0f0";
        ctx.lineWidth = 0.5;
        for (let x = 0; x < W; x += 40) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        }
        for (let y = 0; y < H; y += 40) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        }

        // ── Car proportions (top-down sedan, centred) ────────────────────
        // Total: 360 × 168 px, centred on canvas
        const carL  = 360;   // total length
        const carW  = 168;   // total width (incl. mirrors ~8px each side)
        const bodyW = 152;   // body width without mirrors
        const carX  = cx - carL / 2;
        const carY  = cy - carW / 2;

        // Geometry landmarks (x from carX, front = left)
        const hood      = carX + 50;   // where hood ends / windscreen starts
        const roofFront = carX + 90;   // A-pillar front
        const roofRear  = carX + 270;  // C-pillar rear
        const trunk     = carX + 310;  // where trunk starts
        const carEnd    = carX + carL;

        const bodyTop = cy - bodyW / 2;
        const bodyBot = cy + bodyW / 2;
        const roofTop = cy - 58;
        const roofBot = cy + 58;

        // ── Drop shadow ────────────────────────────────────────────────────
        ctx.shadowColor   = "rgba(0,0,0,0.18)";
        ctx.shadowBlur    = 16;
        ctx.shadowOffsetX = 4;
        ctx.shadowOffsetY = 4;

        // ── Body shape (Bézier curved body) ───────────────────────────────
        const bodyGrad = ctx.createLinearGradient(cx, bodyTop, cx, bodyBot);
        bodyGrad.addColorStop(0,   "#dde3e8");
        bodyGrad.addColorStop(0.3, "#f0f4f7");
        bodyGrad.addColorStop(0.5, "#ffffff");
        bodyGrad.addColorStop(0.7, "#f0f4f7");
        bodyGrad.addColorStop(1,   "#dde3e8");

        ctx.beginPath();
        // Front bumper curve
        ctx.moveTo(carX + 8, bodyTop + 22);
        ctx.bezierCurveTo(carX, bodyTop + 10, carX, bodyTop + 10, carX + 4, cy);
        ctx.bezierCurveTo(carX, bodyBot - 10, carX, bodyBot - 10, carX + 8, bodyBot - 22);
        // Rear left → right along bottom
        ctx.bezierCurveTo(carX + 20, bodyBot + 2, carX + 30, bodyBot + 4, cx, bodyBot + 5);
        ctx.bezierCurveTo(carEnd - 30, bodyBot + 4, carEnd - 20, bodyBot + 2, carEnd - 8, bodyBot - 18);
        // Rear bumper
        ctx.bezierCurveTo(carEnd, bodyBot - 10, carEnd, bodyBot - 10, carEnd - 4, cy);
        ctx.bezierCurveTo(carEnd, bodyTop + 10, carEnd, bodyTop + 10, carEnd - 8, bodyTop + 18);
        // Right side back to front
        ctx.bezierCurveTo(carEnd - 20, bodyTop - 2, carEnd - 30, bodyTop - 4, cx, bodyTop - 5);
        ctx.bezierCurveTo(carX + 30, bodyTop - 4, carX + 20, bodyTop - 2, carX + 8, bodyTop + 22);
        ctx.closePath();
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.shadowBlur  = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = "#95a5a6";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // ── Roof / cabin area ─────────────────────────────────────────────
        const roofGrad = ctx.createLinearGradient(cx, roofTop, cx, roofBot);
        roofGrad.addColorStop(0,   "#c8cfd4");
        roofGrad.addColorStop(0.5, "#e8ecef");
        roofGrad.addColorStop(1,   "#c8cfd4");
        ctx.beginPath();
        ctx.moveTo(roofFront, roofTop);
        ctx.bezierCurveTo(roofFront + 10, roofTop - 3, roofRear - 10, roofTop - 3, roofRear, roofTop);
        ctx.lineTo(roofRear, roofBot);
        ctx.bezierCurveTo(roofRear - 10, roofBot + 3, roofFront + 10, roofBot + 3, roofFront, roofBot);
        ctx.closePath();
        ctx.fillStyle = roofGrad;
        ctx.fill();
        ctx.strokeStyle = "#7f8c8d";
        ctx.lineWidth = 1;
        ctx.stroke();

        // ── Front windscreen ──────────────────────────────────────────────
        ctx.beginPath();
        ctx.moveTo(hood, bodyTop + 14);
        ctx.lineTo(roofFront, roofTop + 2);
        ctx.lineTo(roofFront, roofBot - 2);
        ctx.lineTo(hood, bodyBot - 14);
        ctx.closePath();
        ctx.fillStyle = "rgba(173, 216, 230, 0.55)";
        ctx.fill();
        ctx.strokeStyle = "#aab7c4";
        ctx.lineWidth = 1;
        ctx.stroke();

        // ── Rear windscreen ───────────────────────────────────────────────
        ctx.beginPath();
        ctx.moveTo(trunk, bodyTop + 12);
        ctx.lineTo(roofRear, roofTop + 2);
        ctx.lineTo(roofRear, roofBot - 2);
        ctx.lineTo(trunk, bodyBot - 12);
        ctx.closePath();
        ctx.fillStyle = "rgba(173, 216, 230, 0.45)";
        ctx.fill();
        ctx.strokeStyle = "#aab7c4";
        ctx.lineWidth = 1;
        ctx.stroke();

        // ── Door lines ────────────────────────────────────────────────────
        const door1 = carX + 130;  // front door rear edge
        const door2 = carX + 230;  // rear door rear edge
        ctx.strokeStyle = "#a0aab0";
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 2]);
        // front door
        ctx.beginPath(); ctx.moveTo(door1, bodyTop + 6); ctx.lineTo(door1, bodyBot - 6); ctx.stroke();
        // rear door
        ctx.beginPath(); ctx.moveTo(door2, bodyTop + 6); ctx.lineTo(door2, bodyBot - 6); ctx.stroke();
        ctx.setLineDash([]);

        // ── Door handles (small rectangles) ──────────────────────────────
        ctx.fillStyle = "#7f8c8d";
        // left side handles
        ctx.fillRect(carX + 100, bodyTop + 2,  20, 5);
        ctx.fillRect(carX + 200, bodyTop + 2,  20, 5);
        // right side handles
        ctx.fillRect(carX + 100, bodyBot - 7,  20, 5);
        ctx.fillRect(carX + 200, bodyBot - 7,  20, 5);

        // ── Headlights ────────────────────────────────────────────────────
        ctx.fillStyle = "#fef9c3";
        ctx.strokeStyle = "#d4a900";
        ctx.lineWidth = 1;
        // left
        ctx.beginPath();
        ctx.moveTo(carX + 6, bodyTop + 22);
        ctx.lineTo(carX + 28, bodyTop + 14);
        ctx.lineTo(carX + 28, bodyTop + 32);
        ctx.lineTo(carX + 6, bodyTop + 38);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // right
        ctx.beginPath();
        ctx.moveTo(carX + 6, bodyBot - 22);
        ctx.lineTo(carX + 28, bodyBot - 14);
        ctx.lineTo(carX + 28, bodyBot - 32);
        ctx.lineTo(carX + 6, bodyBot - 38);
        ctx.closePath(); ctx.fill(); ctx.stroke();

        // ── Tail lights ───────────────────────────────────────────────────
        ctx.fillStyle = "#fca5a5";
        ctx.strokeStyle = "#c0392b";
        ctx.lineWidth = 1;
        // left
        ctx.beginPath();
        ctx.moveTo(carEnd - 6, bodyTop + 18);
        ctx.lineTo(carEnd - 26, bodyTop + 12);
        ctx.lineTo(carEnd - 26, bodyTop + 30);
        ctx.lineTo(carEnd - 6, bodyTop + 34);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        // right
        ctx.beginPath();
        ctx.moveTo(carEnd - 6, bodyBot - 18);
        ctx.lineTo(carEnd - 26, bodyBot - 12);
        ctx.lineTo(carEnd - 26, bodyBot - 30);
        ctx.lineTo(carEnd - 6, bodyBot - 34);
        ctx.closePath(); ctx.fill(); ctx.stroke();

        // ── Front grille ──────────────────────────────────────────────────
        ctx.fillStyle = "#34495e";
        this._rrect(ctx, carX + 2, cy - 22, 16, 44, 3);
        ctx.fill();
        ctx.strokeStyle = "#2c3e50";
        ctx.lineWidth = 0.5;
        for (let gy = cy - 18; gy < cy + 18; gy += 7) {
            ctx.beginPath(); ctx.moveTo(carX + 3, gy); ctx.lineTo(carX + 17, gy); ctx.stroke();
        }

        // ── Side mirrors ─────────────────────────────────────────────────
        ctx.fillStyle = "#bdc3c7";
        ctx.strokeStyle = "#95a5a6";
        ctx.lineWidth = 1;
        // left mirror
        this._rrect(ctx, carX + 70, carY,        18, 10, 3); ctx.fill(); ctx.stroke();
        // right mirror
        this._rrect(ctx, carX + 70, carY + carW - 10, 18, 10, 3); ctx.fill(); ctx.stroke();

        // ── Wheels (elliptical, realistic) ────────────────────────────────
        const wFront = carX + 72;
        const wRear  = carX + 288;
        const wLeft  = cy - 82;
        const wRight = cy + 82;
        const outerR = 26, innerR = 17;

        this._wheel(ctx, wFront, wLeft,  outerR, innerR);
        this._wheel(ctx, wFront, wRight, outerR, innerR);
        this._wheel(ctx, wRear,  wLeft,  outerR, innerR);
        this._wheel(ctx, wRear,  wRight, outerR, innerR);

        // ── Direction & scale labels ──────────────────────────────────────
        ctx.font = "bold 11px sans-serif";
        ctx.fillStyle = "#7f8c8d";
        ctx.textAlign = "center";
        ctx.fillText("◀  FRONT", cx, carY + 10);
        ctx.fillText("REAR  ▶", cx, carY + carW - 2);
        ctx.font = "10px sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("LEFT", carX - 2, cy + 3);
        ctx.textAlign = "right";
        ctx.fillText("RIGHT", carX + carL + 2, cy + 3);

        // ── Scale bar ─────────────────────────────────────────────────────
        ctx.strokeStyle = "#bbb";
        ctx.lineWidth = 1;
        ctx.textAlign = "center";
        ctx.font = "9px sans-serif";
        ctx.fillStyle = "#aaa";
        const sbX = 30, sbY = H - 16, sbW = 75;
        ctx.beginPath(); ctx.moveTo(sbX, sbY); ctx.lineTo(sbX + sbW, sbY); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(sbX, sbY - 4); ctx.lineTo(sbX, sbY + 4); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(sbX + sbW, sbY - 4); ctx.lineTo(sbX + sbW, sbY + 4); ctx.stroke();
        ctx.fillText("≈ 1 m", sbX + sbW / 2, sbY - 5);

        // reset
        ctx.textAlign = "left";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#000";
        ctx.setLineDash([]);
    }

    // ── Front view (head-on, 700×400) ─────────────────────────────────────

    _drawFrontView() {
        const ctx = this._ctx;
        const W = LOGICAL_W;
        const H = LOGICAL_H;
        ctx.clearRect(0, 0, W, H);

        // grid
        ctx.strokeStyle = "#f0f0f0"; ctx.lineWidth = 0.5;
        for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
        for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }

        const cx = W / 2, groundY = H - 60;
        const bodyW = 300, roofW = 220, bodyH = 130, roofH = 80;
        const bodyX = cx - bodyW / 2, bodyY = groundY - bodyH;
        const roofX = cx - roofW / 2, roofY = bodyY - roofH;

        // drop shadow
        ctx.shadowColor = "rgba(0,0,0,0.15)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;

        // body
        const bg = ctx.createLinearGradient(bodyX, 0, bodyX + bodyW, 0);
        bg.addColorStop(0, "#c8cfd4"); bg.addColorStop(0.5, "#f0f4f7"); bg.addColorStop(1, "#c8cfd4");
        this._rrect(ctx, bodyX, bodyY, bodyW, bodyH, 12);
        ctx.fillStyle = bg; ctx.fill(); ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = "#95a5a6"; ctx.lineWidth = 1.5; ctx.stroke();

        // roof
        const rg = ctx.createLinearGradient(roofX, 0, roofX + roofW, 0);
        rg.addColorStop(0, "#b0bec5"); rg.addColorStop(0.5, "#e0e6ea"); rg.addColorStop(1, "#b0bec5");
        this._rrect(ctx, roofX, roofY, roofW, roofH, 16);
        ctx.fillStyle = rg; ctx.fill();
        ctx.strokeStyle = "#7f8c8d"; ctx.lineWidth = 1; ctx.stroke();

        // windscreen
        const wsX = roofX + 10, wsY = roofY + 8, wsW = roofW - 20, wsH = roofH - 16;
        this._rrect(ctx, wsX, wsY, wsW, wsH, 10);
        ctx.fillStyle = "rgba(173,216,230,0.6)"; ctx.fill();
        ctx.strokeStyle = "#aab7c4"; ctx.lineWidth = 1; ctx.stroke();

        // headlights
        const hlY = bodyY + 20, hlH = 30;
        [[bodyX + 10, "#fef9c3", "#d4a900"], [bodyX + bodyW - 60, "#fef9c3", "#d4a900"]].forEach(([x, f, s]) => {
            this._rrect(ctx, x, hlY, 50, hlH, 6);
            ctx.fillStyle = f; ctx.fill(); ctx.strokeStyle = s; ctx.lineWidth = 1; ctx.stroke();
        });

        // grille
        this._rrect(ctx, cx - 60, bodyY + bodyH - 40, 120, 32, 4);
        ctx.fillStyle = "#34495e"; ctx.fill();
        ctx.strokeStyle = "#2c3e50"; ctx.lineWidth = 0.5;
        for (let gx = cx - 54; gx < cx + 54; gx += 14) {
            ctx.beginPath(); ctx.moveTo(gx, bodyY + bodyH - 38); ctx.lineTo(gx, bodyY + bodyH - 10); ctx.stroke();
        }

        // wheels
        [[bodyX - 10, groundY], [bodyX + bodyW - 30, groundY]].forEach(([wx, wy]) => {
            ctx.beginPath(); ctx.ellipse(wx + 20, wy, 38, 18, 0, 0, Math.PI * 2);
            ctx.fillStyle = "#2c2c2c"; ctx.fill();
            ctx.beginPath(); ctx.ellipse(wx + 20, wy, 24, 11, 0, 0, Math.PI * 2);
            ctx.fillStyle = "#bdc3c7"; ctx.fill();
        });

        // ground line
        ctx.strokeStyle = "#95a5a6"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(bodyX - 40, groundY + 18); ctx.lineTo(bodyX + bodyW + 40, groundY + 18); ctx.stroke();

        // label
        ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#7f8c8d"; ctx.textAlign = "center";
        ctx.fillText("FRONT VIEW", cx, H - 20);
        ctx.textAlign = "left";
    }

    // ── Rear view (700×400) ────────────────────────────────────────────────

    _drawRearView() {
        const ctx = this._ctx;
        const W = LOGICAL_W;
        const H = LOGICAL_H;
        ctx.clearRect(0, 0, W, H);

        ctx.strokeStyle = "#f0f0f0"; ctx.lineWidth = 0.5;
        for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
        for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }

        const cx = W / 2, groundY = H - 60;
        const bodyW = 300, roofW = 220, bodyH = 130, roofH = 80;
        const bodyX = cx - bodyW / 2, bodyY = groundY - bodyH;
        const roofX = cx - roofW / 2, roofY = bodyY - roofH;

        ctx.shadowColor = "rgba(0,0,0,0.15)"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;

        const bg = ctx.createLinearGradient(bodyX, 0, bodyX + bodyW, 0);
        bg.addColorStop(0, "#c8cfd4"); bg.addColorStop(0.5, "#f0f4f7"); bg.addColorStop(1, "#c8cfd4");
        this._rrect(ctx, bodyX, bodyY, bodyW, bodyH, 12);
        ctx.fillStyle = bg; ctx.fill();
        ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = "#95a5a6"; ctx.lineWidth = 1.5; ctx.stroke();

        const rg = ctx.createLinearGradient(roofX, 0, roofX + roofW, 0);
        rg.addColorStop(0, "#b0bec5"); rg.addColorStop(0.5, "#e0e6ea"); rg.addColorStop(1, "#b0bec5");
        this._rrect(ctx, roofX, roofY, roofW, roofH, 16);
        ctx.fillStyle = rg; ctx.fill();
        ctx.strokeStyle = "#7f8c8d"; ctx.lineWidth = 1; ctx.stroke();

        // rear windscreen
        const wsX = roofX + 10, wsY = roofY + 8, wsW = roofW - 20, wsH = roofH - 16;
        this._rrect(ctx, wsX, wsY, wsW, wsH, 10);
        ctx.fillStyle = "rgba(173,216,230,0.5)"; ctx.fill();
        ctx.strokeStyle = "#aab7c4"; ctx.lineWidth = 1; ctx.stroke();

        // tail lights (red)
        [[bodyX + 10, "#fca5a5", "#c0392b"], [bodyX + bodyW - 60, "#fca5a5", "#c0392b"]].forEach(([x, f, s]) => {
            this._rrect(ctx, x, bodyY + 20, 50, 30, 6);
            ctx.fillStyle = f; ctx.fill(); ctx.strokeStyle = s; ctx.lineWidth = 1; ctx.stroke();
        });

        // licence plate
        this._rrect(ctx, cx - 40, bodyY + bodyH - 36, 80, 24, 3);
        ctx.fillStyle = "#fefce8"; ctx.fill();
        ctx.strokeStyle = "#d1d5db"; ctx.lineWidth = 1; ctx.stroke();
        ctx.font = "bold 9px sans-serif"; ctx.fillStyle = "#374151"; ctx.textAlign = "center";
        ctx.fillText("BRIGHT 01", cx, bodyY + bodyH - 18);

        // wheels
        [[bodyX - 10, groundY], [bodyX + bodyW - 30, groundY]].forEach(([wx, wy]) => {
            ctx.beginPath(); ctx.ellipse(wx + 20, wy, 38, 18, 0, 0, Math.PI * 2);
            ctx.fillStyle = "#2c2c2c"; ctx.fill();
            ctx.beginPath(); ctx.ellipse(wx + 20, wy, 24, 11, 0, 0, Math.PI * 2);
            ctx.fillStyle = "#bdc3c7"; ctx.fill();
        });

        ctx.strokeStyle = "#95a5a6"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(bodyX - 40, groundY + 18); ctx.lineTo(bodyX + bodyW + 40, groundY + 18); ctx.stroke();

        ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#7f8c8d"; ctx.textAlign = "center";
        ctx.fillText("REAR VIEW", cx, H - 20);
        ctx.textAlign = "left";
    }

    // ── Side view (left / right, 700×400) ─────────────────────────────────

    _drawSideView(side) {
        const ctx = this._ctx;
        const W = LOGICAL_W;
        const H = LOGICAL_H;
        ctx.clearRect(0, 0, W, H);

        ctx.strokeStyle = "#f0f0f0"; ctx.lineWidth = 0.5;
        for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
        for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }

        const groundY = H - 70;
        const carL = 420, carBodyH = 110, roofH = 80, roofOffsetL = 80, roofOffsetR = 100;
        const carX = (W - carL) / 2;
        const bodyY = groundY - carBodyH;

        // flip for right view
        if (side === "right") {
            ctx.save();
            ctx.translate(W, 0);
            ctx.scale(-1, 1);
        }

        ctx.shadowColor = "rgba(0,0,0,0.12)"; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;

        // body
        const bg = ctx.createLinearGradient(0, bodyY, 0, groundY);
        bg.addColorStop(0, "#e0e7eb"); bg.addColorStop(0.5, "#f5f8fa"); bg.addColorStop(1, "#c8cfd4");
        ctx.beginPath();
        ctx.moveTo(carX + 20, groundY);
        ctx.lineTo(carX + 20, bodyY + 10);
        ctx.bezierCurveTo(carX + 20, bodyY, carX + 35, bodyY - 5, carX + 50, bodyY - 8);
        // bonnet slope up
        ctx.bezierCurveTo(carX + 90, bodyY - 12, carX + roofOffsetL, bodyY - roofH, carX + roofOffsetL, bodyY - roofH);
        // roofline
        ctx.lineTo(carX + carL - roofOffsetR, bodyY - roofH);
        // C pillar down
        ctx.bezierCurveTo(carX + carL - roofOffsetR + 20, bodyY - roofH, carX + carL - 30, bodyY - 5, carX + carL - 10, bodyY);
        ctx.lineTo(carX + carL - 10, groundY);
        ctx.closePath();
        ctx.fillStyle = bg; ctx.fill();
        ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = "#95a5a6"; ctx.lineWidth = 1.5; ctx.stroke();

        // windscreen (front)
        ctx.beginPath();
        ctx.moveTo(carX + 50, bodyY - 8);
        ctx.bezierCurveTo(carX + 90, bodyY - 12, carX + roofOffsetL, bodyY - roofH, carX + roofOffsetL, bodyY - roofH);
        ctx.lineTo(carX + roofOffsetL + 10, bodyY - roofH);
        ctx.bezierCurveTo(carX + 100, bodyY - 12, carX + 60, bodyY, carX + 60, bodyY);
        ctx.closePath();
        ctx.fillStyle = "rgba(173,216,230,0.6)"; ctx.fill();
        ctx.strokeStyle = "#aab7c4"; ctx.lineWidth = 1; ctx.stroke();

        // rear windscreen
        ctx.beginPath();
        ctx.moveTo(carX + carL - roofOffsetR, bodyY - roofH);
        ctx.lineTo(carX + carL - roofOffsetR - 10, bodyY - roofH);
        ctx.bezierCurveTo(carX + carL - 80, bodyY - 10, carX + carL - 60, bodyY, carX + carL - 60, bodyY);
        ctx.lineTo(carX + carL - 30, bodyY - 5);
        ctx.bezierCurveTo(carX + carL - roofOffsetR + 10, bodyY - roofH + 5, carX + carL - roofOffsetR, bodyY - roofH, carX + carL - roofOffsetR, bodyY - roofH);
        ctx.closePath();
        ctx.fillStyle = "rgba(173,216,230,0.45)"; ctx.fill();
        ctx.strokeStyle = "#aab7c4"; ctx.lineWidth = 1; ctx.stroke();

        // door lines (dashed)
        const door1x = carX + 150, door2x = carX + 275;
        ctx.strokeStyle = "#a0aab0"; ctx.lineWidth = 0.8; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(door1x, bodyY - 2); ctx.lineTo(door1x, groundY - 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(door2x, bodyY - 2); ctx.lineTo(door2x, groundY - 2); ctx.stroke();
        ctx.setLineDash([]);

        // headlight
        this._rrect(ctx, carX + 12, bodyY - 2, 22, 16, 4);
        ctx.fillStyle = "#fef9c3"; ctx.fill();
        ctx.strokeStyle = "#d4a900"; ctx.lineWidth = 1; ctx.stroke();

        // tail light
        this._rrect(ctx, carX + carL - 34, bodyY - 2, 22, 16, 4);
        ctx.fillStyle = "#fca5a5"; ctx.fill();
        ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 1; ctx.stroke();

        // door handles
        ctx.fillStyle = "#7f8c8d";
        ctx.fillRect(carX + 190, bodyY + carBodyH * 0.4, 24, 7);
        ctx.fillRect(carX + 310, bodyY + carBodyH * 0.4, 24, 7);

        // wheels
        const wFrontX = carX + 78,  wRearX = carX + carL - 80, wheelR = 40;
        [wFrontX, wRearX].forEach(wx => {
            this._wheel(ctx, wx, groundY, wheelR, wheelR * 0.65);
        });

        // ground line
        ctx.strokeStyle = "#95a5a6"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(carX - 20, groundY + wheelR * 0.5); ctx.lineTo(carX + carL + 20, groundY + wheelR * 0.5); ctx.stroke();

        if (side === "right") { ctx.restore(); }

        ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#7f8c8d"; ctx.textAlign = "center";
        ctx.fillText(side === "left" ? "LEFT VIEW" : "RIGHT VIEW", W / 2, H - 20);
        ctx.textAlign = "left";
    }

    /**
     * E-Step 2: active Pre-Wash / Post-Wash bucket (markers + in-memory images per view).
     */
    _getCurrentModeData() {
        return this.state.inspectionMode === "after" ? this._modeData.after : this._modeData.before;
    }

    /** New marker id unique across both mode buckets (avoids collisions before v3). */
    _getNextMarkerId() {
        const all = [...this._modeData.before.markers, ...this._modeData.after.markers];
        return all.length ? Math.max(...all.map(m => m.id)) + 1 : 1;
    }

    /** Deep-clone one v3-style branch `{ markers, images }` for RAM buckets. */
    _cloneInspectionBucket(source) {
        const out = { markers: [], images: {} };
        if (!source || typeof source !== "object") {
            return out;
        }
        if (Array.isArray(source.markers)) {
            out.markers = source.markers.map(m => ({ ...m }));
        }
        if (source.images && typeof source.images === "object") {
            for (const view of INSPECTION_VIEWS) {
                const cell = source.images[view];
                const img = cell && cell.image;
                if (img) {
                    out.images[view] = { image: img };
                }
            }
        }
        return out;
    }

    /**
     * Fill `_modeData.before` / `.after` from record JSON (v0–v3 upgrade path).
     * v0/v1/v2 → build `before`, then clone into `after`. v3 → load each branch.
     */
    _hydrateModeBucketsFromRecord() {
        const val = this.props.record.data[this.props.name];
        const empty = () => ({ markers: [], images: {} });
        if (!val) {
            this._modeData = { before: empty(), after: empty() };
            return;
        }
        if (val._v === 3) {
            this._modeData = {
                before: this._cloneInspectionBucket(val.before),
                after: this._cloneInspectionBucket(val.after),
            };
            return;
        }

        const before = empty();
        if (val._v === 2 && Array.isArray(val.markers)) {
            before.markers = val.markers.map(m => ({ ...m }));
        }
        for (const view of INSPECTION_VIEWS) {
            let src = null;
            if (val._v === 2 && val.images && val.images[view]) {
                src = val.images[view].image || null;
            } else if (val._v === 1 && val[view]) {
                src = val[view].image || null;
            } else if ((!val._v || val._v === 0) && view === "top" && val.image) {
                src = val.image;
            }
            if (src) {
                before.images[view] = { image: src };
            }
        }
        const after = this._cloneInspectionBucket(before);
        this._modeData = { before, after };
    }

    /**
     * @param {boolean} [fromRecord=false]  When true, re-clone DB JSON into both mode buckets (initial mount only).
     */
    _loadSavedImage(fromRecord = false) {
        if (fromRecord) {
            this._hydrateModeBucketsFromRecord();
        }
        this._loadSavedFreehand();
        this._drawMarkers();
    }

    /** Load only the freehand PNG layer for the active mode bucket (no markers). */
    _loadSavedFreehand() {
        const d = this._getCurrentModeData();
        const src = d.images && d.images[this.state.currentView] && d.images[this.state.currentView].image;
        if (!src || !this._ctx) { return; }
        const img = new Image();
        img.onload = () => {
            try {
                this._ctx.drawImage(img, 0, 0, LOGICAL_W, LOGICAL_H);
                this._drawMarkers();
            } catch (_) {}
        };
        img.src = src;
    }

    _serializeMarkers(arr) {
        return arr.map(m => ({
            id: m.id, view: m.view,
            x_pct: m.x_pct, y_pct: m.y_pct,
            type: m.type, color: m.color, code: m.code, note: m.note,
        }));
    }

    _serializeImagesFromBucket(bucket) {
        const images = {};
        for (const view of INSPECTION_VIEWS) {
            const im = bucket.images[view] && bucket.images[view].image;
            if (im) {
                images[view] = { image: im };
            }
        }
        return images;
    }

    _saveData() {
        if (this.props.readonly || !this._canvas) { return; }
        try {
            // Snapshot at logical resolution so saved PNGs stay 700×400
            // regardless of DPR or display size — keeps file size and
            // v0/v1/v2 backward-compat invariant.
            const tmp = document.createElement("canvas");
            tmp.width = LOGICAL_W;
            tmp.height = LOGICAL_H;
            tmp.getContext("2d").drawImage(this._canvas, 0, 0, LOGICAL_W, LOGICAL_H);
            const image = tmp.toDataURL("image/png");
            const d = this._getCurrentModeData();
            d.images[this.state.currentView] = { image };

            // E-Step 3: always persist full dual-state v3 (both buckets).
            this.props.record.update({
                [this.props.name]: {
                    _v: 3,
                    before: {
                        images: this._serializeImagesFromBucket(this._modeData.before),
                        markers: this._serializeMarkers(this._modeData.before.markers),
                    },
                    after: {
                        images: this._serializeImagesFromBucket(this._modeData.after),
                        markers: this._serializeMarkers(this._modeData.after.markers),
                    },
                },
            });
        } catch (e) {
            console.error("[CarInspectionWidget] save error:", e);
        }
    }

    _pos(ev) {
        const r = this._canvas.getBoundingClientRect();
        return {
            x: (ev.clientX - r.left) * (LOGICAL_W  / r.width),
            y: (ev.clientY - r.top)  * (LOGICAL_H / r.height),
        };
    }

    // ── Phase D-Step 1: Touch → Mouse normaliser ──────────────────────────
    // Touch events expose coordinates on touches[0] / changedTouches[0].
    // Existing mouse handlers only read clientX/clientY, so a thin POJO is
    // sufficient — no duplication of drawing logic.
    _normalizeTouchEvent(ev) {
        const t = (ev.touches && ev.touches[0])
               || (ev.changedTouches && ev.changedTouches[0]);
        if (!t) { return null; }
        return { clientX: t.clientX, clientY: t.clientY };
    }

    _bindTouchListeners() {
        if (!this._canvas || this._touchListenersBound) { return; }
        this._canvas.addEventListener("touchstart", this._boundTouchStart, this._touchListenerOptions);
        this._canvas.addEventListener("touchmove", this._boundTouchMove, this._touchListenerOptions);
        this._canvas.addEventListener("touchend", this._boundTouchEnd, this._touchListenerOptions);
        this._canvas.addEventListener("touchcancel", this._boundTouchEnd, this._touchListenerOptions);
        this._touchListenersBound = true;
    }

    _unbindTouchListeners() {
        if (!this._canvas || !this._touchListenersBound) { return; }
        this._canvas.removeEventListener("touchstart", this._boundTouchStart, this._touchListenerOptions);
        this._canvas.removeEventListener("touchmove", this._boundTouchMove, this._touchListenerOptions);
        this._canvas.removeEventListener("touchend", this._boundTouchEnd, this._touchListenerOptions);
        this._canvas.removeEventListener("touchcancel", this._boundTouchEnd, this._touchListenerOptions);
        this._touchListenersBound = false;
    }

    // ── Phase D-Step 3: Responsive canvas (ResizeObserver + DPR) ──────────
    // Keeps a fixed logical drawing space (LOGICAL_W × LOGICAL_H). The CSS
    // box scales with the wrapper width up to LOGICAL_W; the backing store is
    // multiplied by devicePixelRatio so retina renders sharp; the 2D context
    // transform maps logical coords → backing pixels so existing drawing code
    // is unchanged. Returns true if dimensions actually changed.
    _applyCanvasSize() {
        if (!this._canvas || !this._ctx) { return false; }
        const wrapper = this._canvas.parentElement;
        if (!wrapper) { return false; }
        const dpr = window.devicePixelRatio || 1;
        const containerW = wrapper.clientWidth || 0;
        // Hidden tab / detached layout: fall back to logical full size; the
        // ResizeObserver will re-fire when the tab becomes visible.
        const cssW = containerW > 0
            ? Math.max(50, Math.min(LOGICAL_W, containerW))
            : LOGICAL_W;
        const cssH = Math.round(cssW * (LOGICAL_H / LOGICAL_W));
        if (cssW === this._lastCssW && Math.abs(dpr - this._lastDpr) < 0.01) {
            return false;
        }
        this._canvas.style.width = cssW + "px";
        this._canvas.style.height = cssH + "px";
        const bw = Math.max(1, Math.round(cssW * dpr));
        const bh = Math.max(1, Math.round(cssH * dpr));
        // Only assign when changed — assigning resets the canvas state.
        if (this._canvas.width !== bw)  { this._canvas.width  = bw; }
        if (this._canvas.height !== bh) { this._canvas.height = bh; }
        // Re-apply transform after every (re)size — assigning width/height
        // clears all 2D-context state including transforms.
        this._ctx.setTransform(bw / LOGICAL_W, 0, 0, bh / LOGICAL_H, 0, 0);
        this._lastCssW = cssW;
        this._lastDpr = dpr;
        return true;
    }

    _observeResize() {
        if (typeof ResizeObserver === "undefined") { return; }  // graceful fallback
        const wrapper = this._canvas && this._canvas.parentElement;
        if (!wrapper) { return; }
        this._resizeObserver = new ResizeObserver(() => {
            // Coalesce bursts of resize events into one redraw per frame.
            if (this._resizeRafId) { cancelAnimationFrame(this._resizeRafId); }
            this._resizeRafId = requestAnimationFrame(() => {
                this._resizeRafId = 0;
                try {
                    if (this._applyCanvasSize()) {
                        this._redrawAll();
                    }
                } catch (e) {
                    console.error("[CarInspectionWidget] resize error:", e);
                }
            });
        });
        this._resizeObserver.observe(wrapper);
    }

    // ── E-Step 5: lock detection ────────────────────────────────────────────

    /**
     * Returns true when the CURRENT inspection mode must be treated as read-only.
     *
     * Rules (frontend-only; no network call):
     *  1. props.readonly → entire widget is readonly (standard Odoo form behaviour).
     *  2. inspectionMode === "before" AND the task is locked:
     *     a. x_inspection_prewash_locked field is true (computed server-side from
     *        task.state and stage_id.fold; loaded invisibly in the form view).
     *     b. Fallback direct state check for portal contexts where the computed
     *        field may not be present in the serialised record data.
     *
     * Post-Wash ("after") is NOT locked by this helper; it stays editable as long
     * as props.readonly is false.
     */
    _isCurrentModeReadonly() {
        if (this.props.readonly) { return true; }
        if (this.state.inspectionMode === "before") {
            const data = this.props.record.data;
            // Primary signal: server-computed boolean exposed via invisible form field.
            if (data.x_inspection_prewash_locked === true) { return true; }
            // Fallback: read task.state directly (covers portal context where
            // x_inspection_prewash_locked may not be loaded into record.data).
            const taskState = data.state;
            if (taskState === "1_done" || taskState === "1_canceled") { return true; }
        }
        return false;
    }

    // ── Handlers ───────────────────────────────────────────────────────────

    onMouseDown(ev) {
        if (this.props.readonly || !this._ctx) { return; }
        if (this._isCurrentModeReadonly()) { return; }   // E-Step 5
        if (this.state.drawingMode === "marker") {
            const p = this._pos(ev);
            const hit = this._hitMarker(p.x, p.y);
            if (hit) {
                // Open popover on existing marker
                const rect = this._canvas.getBoundingClientRect();
                this._openPopover(hit, ev.clientX - rect.left, ev.clientY - rect.top);
            } else {
                // Place new marker
                this.state.popover = null;
                this._placeMarker(p.x, p.y);
            }
            return;
        }
        this.state.popover = null;
        this._isDrawing = true;
        this._lastPos = this._pos(ev);
    }

    onMouseMove(ev) {
        if (!this._isDrawing || !this._ctx) { return; }
        const p = this._pos(ev);
        this._ctx.beginPath();
        this._ctx.strokeStyle = this.state.color;
        this._ctx.lineWidth = 3;
        this._ctx.lineCap = "round";
        this._ctx.lineJoin = "round";
        this._ctx.moveTo(this._lastPos.x, this._lastPos.y);
        this._ctx.lineTo(p.x, p.y);
        this._ctx.stroke();
        this._lastPos = p;
    }

    onMouseUp() {
        if (!this._isDrawing) { return; }
        this._isDrawing = false;
        this._lastPos = null;
        this._saveData();
    }

    // ── Phase D-Step 1: Touch proxies ──────────────────────────────────────
    // These do NOT duplicate drawing logic — they normalise the event and
    // forward to the existing mouse handlers. preventDefault() is called only
    // when our handler is actively engaged (freehand drawing or marker tap)
    // so that page scroll/pinch-zoom outside the canvas remains untouched.

    onTouchStart(ev) {
        if (this.props.readonly || !this._ctx) { return; }
        if (this._isCurrentModeReadonly()) { return; }   // E-Step 5
        const t = this._normalizeTouchEvent(ev);
        if (!t) { return; }
        if (typeof ev.preventDefault === "function") { ev.preventDefault(); }
        this.onMouseDown(t);
    }

    onTouchMove(ev) {
        if (!this._isDrawing) { return; }
        const t = this._normalizeTouchEvent(ev);
        if (!t) { return; }
        if (typeof ev.preventDefault === "function") { ev.preventDefault(); }
        this.onMouseMove(t);
    }

    onTouchEnd() {
        this.onMouseUp();
    }

    setColor(color) {
        this.state.color = color;
    }

    setDrawingMode(mode) {
        this.state.drawingMode = mode;
    }

    /**
     * E-Step 4: toggle Pre-Wash / Post-Wash inspection phase.
     * Saves the current canvas into the active bucket first (mirrors switchView behaviour),
     * then redraws outline + freehand + markers from the new mode's bucket.
     * No DB re-hydration; no schema change.
     */
    setInspectionMode(mode) {
        const next = mode === "after" ? "after" : "before";
        if (this.state.inspectionMode === next) {
            return;
        }
        // Persist the current view's canvas to the outgoing mode's bucket before switching.
        this._saveData();
        this.state.inspectionMode = next;
        this.state.popover = null;
        setTimeout(() => {
            try {
                this._drawCarOutline();
                this._loadSavedImage(false);   // reads _getCurrentModeData() (now "next" mode)
            } catch (e) {
                console.error("[CarInspectionWidget] setInspectionMode error:", e);
            }
        }, 0);
    }

    switchView(view) {
        if (this.props.readonly || view === this.state.currentView) { return; }
        this._saveData();
        this.state.currentView = view;
        this.state.popover = null;
        setTimeout(() => {
            try {
                this._drawCarOutline();
                this._loadSavedImage(false);
            } catch (e) {
                console.error("[CarInspectionWidget] switchView error:", e);
            }
        }, 0);
    }

    clearCanvas() {
        if (this.props.readonly || !this._ctx) { return; }
        if (this._isCurrentModeReadonly()) { return; }   // E-Step 5
        this._drawCarOutline();
        this._saveData();
    }
}

export const carInspectionField = {
    component: CarInspectionWidget,
    displayName: "Car Inspection",
    supportedTypes: ["json"],
};

registry.category("fields").add("car_inspection_widget", carInspectionField);
