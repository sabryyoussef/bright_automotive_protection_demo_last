/** @odoo-module **/

import { Component, useRef, useState, onMounted } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { standardFieldProps } from "@web/views/fields/standard_field_props";

// Module-level constant — never touched by OWL's reactive proxy system
const TOOLS = [
    { color: "#e74c3c", label: "Scratch" },
    { color: "#e67e22", label: "Crack" },
    { color: "#3498db", label: "Chip" },
    { color: "#8e44ad", label: "Rust" },
    { color: "#27ae60", label: "Other" },
];

export class CarInspectionWidget extends Component {
    static template = "gap1_inspection.CarInspectionWidget";
    static components = {};
    static props = {
        ...standardFieldProps,
    };

    setup() {
        this.TOOLS = TOOLS;
        this.canvasRef = useRef("canvas");
        this.state = useState({ color: TOOLS[0].color });
        this._isDrawing = false;
        this._lastPos = null;
        this._canvas = null;
        this._ctx = null;

        onMounted(() => {
            // Defer canvas init to stay outside OWL's render cycle
            setTimeout(() => {
                try {
                    this._canvas = this.canvasRef.el;
                    if (!this._canvas) { return; }
                    this._ctx = this._canvas.getContext("2d");
                    this._drawCarOutline();
                    this._loadSavedImage();
                } catch (e) {
                    console.error("[CarInspectionWidget] canvas init error:", e);
                }
            }, 0);
        });
    }

    // ── Drawing ────────────────────────────────────────────────────────────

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

    _drawCarOutline() {
        const ctx = this._ctx;
        const W = this._canvas.width;
        const H = this._canvas.height;
        const cx = W / 2;
        const cW = 120, cH = 220;
        const cX = cx - cW / 2, cY = (H - cH) / 2;

        ctx.clearRect(0, 0, W, H);

        // body
        ctx.fillStyle = "#ecf0f1";
        ctx.strokeStyle = "#95a5a6";
        ctx.lineWidth = 1.5;
        this._rrect(ctx, cX, cY, cW, cH, 18);
        ctx.fill(); ctx.stroke();

        // windscreens
        ctx.fillStyle = "#d6eaf8";
        ctx.strokeStyle = "#aab7c4";
        this._rrect(ctx, cX + 15, cY + 28, cW - 30, 42, 8);
        ctx.fill(); ctx.stroke();
        this._rrect(ctx, cX + 15, cY + cH - 70, cW - 30, 40, 8);
        ctx.fill(); ctx.stroke();

        // wheels
        ctx.fillStyle = "#555";
        ctx.strokeStyle = "transparent";
        ctx.fillRect(cX - 18, cY + 25, 14, 36);
        ctx.fillRect(cX + cW + 4, cY + 25, 14, 36);
        ctx.fillRect(cX - 18, cY + cH - 60, 14, 36);
        ctx.fillRect(cX + cW + 4, cY + cH - 60, 14, 36);

        // labels
        ctx.fillStyle = "#7f8c8d";
        ctx.font = "11px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("FRONT", cx, cY - 8);
        ctx.fillText("REAR",  cx, cY + cH + 18);
        ctx.textAlign = "left";
        ctx.fillText("L", cX - 13, H / 2 + 4);
        ctx.textAlign = "right";
        ctx.fillText("R", cX + cW + 18, H / 2 + 4);

        ctx.textAlign = "left";
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#000";
    }

    _loadSavedImage() {
        const val = this.props.record.data[this.props.name];
        if (val && val.image) {
            const img = new Image();
            img.onload = () => {
                try { this._ctx.drawImage(img, 0, 0); } catch (_) {}
            };
            img.src = val.image;
        }
    }

    _saveData() {
        if (this.props.readonly || !this._canvas) { return; }
        try {
            const image = this._canvas.toDataURL("image/png");
            this.props.record.update({ [this.props.name]: { image } });
        } catch (e) {
            console.error("[CarInspectionWidget] save error:", e);
        }
    }

    _pos(ev) {
        const r = this._canvas.getBoundingClientRect();
        return {
            x: (ev.clientX - r.left) * (this._canvas.width  / r.width),
            y: (ev.clientY - r.top)  * (this._canvas.height / r.height),
        };
    }

    // ── Handlers ───────────────────────────────────────────────────────────

    onMouseDown(ev) {
        if (this.props.readonly || !this._ctx) { return; }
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

    setColor(color) {
        this.state.color = color;
    }

    clearCanvas() {
        if (this.props.readonly || !this._ctx) { return; }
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
