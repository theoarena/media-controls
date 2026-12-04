import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import GObject from "gi://GObject";
import St from "gi://St";
import * as Slider from "resource:///org/gnome/shell/ui/slider.js";

import { msToHHMMSS } from "../../utils/common.js";

/** @extends St.BoxLayout */
class MenuSlider extends St.BoxLayout {
    /**
     * @private
     * @type {Clutter.PropertyTransition}
     */
    transition;

    /**
     * @private
     * @type {Slider.Slider}
     */
    slider;
    /**
     * @private
     * @type {St.BoxLayout}
     */
    textBox;
    /**
     * @private
     * @type {St.Label}
     */
    elapsedLabel;
    /**
     * @private
     * @type {St.Label}
     */
    durationLabel;

    /**
     * @private
     * @type {boolean}
     */
    dragPaused;
    /**
     * @private
     * @type {boolean}
     */
    disabled;

    /**
     * @private
     * @type {number}
     */
    rate;

    /**
     *
     */
    constructor() {
        super({ vertical: true });
        this.rate = 1.0;
        this.elapsedTimerId = null;
        this._isDestroyed = false;
        this.slider = new Slider.Slider(0);
        this.textBox = new St.BoxLayout();
        this.elapsedLabel = new St.Label({
            text: "00:00",
            xExpand: true,
            xAlign: Clutter.ActorAlign.START,
        });
        this.durationLabel = new St.Label({
            text: "00:00",
            xExpand: true,
            xAlign: Clutter.ActorAlign.END,
        });

        this.slider.connectObject(
            "drag-begin",
            () => {
                if (this.transition.is_playing() && this.disabled === false) {
                    this.transition.pause();
                    this.stopElapsedTimer();
                    this.dragPaused = true;
                }
                return Clutter.EVENT_PROPAGATE;
            },
            "drag-end",
            () => {
                const ms = this.slider.value * this.transition.duration;
                this.elapsedLabel.text = msToHHMMSS(ms * this.rate);
                this.emit("seeked", Math.floor(ms * 1000));
                if (this.dragPaused && !this._isDestroyed && this.is_mapped() && this.get_stage() != null) {
                    this.transition.advance(ms);
                    this.transition.start();
                    this.startElapsedTimer();
                    this.dragPaused = false;
                }
                return Clutter.EVENT_PROPAGATE;
            },
            "scroll-event",
            () => {
                return Clutter.EVENT_STOP;
            },
            this,
        );

        const initial = new GObject.Value();
        initial.init(GObject.TYPE_INT);
        initial.set_int(0);
        const final = new GObject.Value();
        final.init(GObject.TYPE_INT);
        final.set_int(1);
        this.transition = new Clutter.PropertyTransition({
            propertyName: "value",
            progressMode: Clutter.AnimationMode.LINEAR,
            repeatCount: 1,
            interval: new Clutter.Interval({
                valueType: GObject.TYPE_DOUBLE,
                initial: initial,
                final: final,
            }),
        });

        this.textBox.add_child(this.elapsedLabel);
        this.textBox.add_child(this.durationLabel);
        this.add_child(this.textBox);
        this.add_child(this.slider);
        // Pause transition before adding to prevent auto-start
        this.transition.pause();
        this.slider.add_transition("progress", this.transition);

        this.connect("notify::mapped", () => {
            if (!this.is_mapped()) {
                this.pauseTransition();
            }
        });
        // Use regular destroy signal connection instead of vfunc_destroy
        this.connect("destroy", this.onDestroy.bind(this));
        this.setDisabled(true);
    }

    /**
     * @public
     * @param {number} position
     * @param {number} length
     * @param {number} rate
     * @returns {void}
     */
    updateSlider(position, length, rate) {
        this.rate = rate || 1.0;
        this.setLength(length);
        this.setPosition(position);
    }

    /**
     * @public
     * @param {number} rate
     * @returns {void}
     */
    setRate(rate) {
        const oldRate = this.rate;
        this.rate = rate || 1.0;
        this.setPosition(this.transition.get_elapsed_time() * oldRate * 1000);
        this.setLength(this.transition.duration * oldRate * 1000);
    }

    /**
     * @public
     * @param {number} position
     * @returns {void}
     */
    setPosition(position) {
        position = position / 1000;
        this.elapsedLabel.text = msToHHMMSS(position);
        const adjustedPos = position / this.rate;
        const duration = this.transition.duration;
        this.slider.value = duration > 0 ? Math.max(0, Math.min(1, adjustedPos / duration)) : 0;
        this.transition.advance(adjustedPos);
    }

    /**
     * @public
     * @param {number} length
     * @returns {void}
     */
    setLength(length) {
        length = length / 1000;
        this.durationLabel.text = msToHHMMSS(length);
        this.slider.value = 0;
        this.transition.set_duration(Math.max(1, length / this.rate));
        this.transition.rewind();
    }

    /**
     * @public
     * @returns {void}
     */
    pauseTransition() {
        this.stopElapsedTimer();
        if (this.disabled === false) {
            this.transition.pause();
        }
    }

    /**
     * @public
     * @returns {void}
     */
    resumeTransition() {
        if (this._isDestroyed || this.disabled !== false || !this.is_mapped() || this.get_stage() == null) {
            return;
        }
        this.transition.start();
        this.startElapsedTimer();
    }

    /**
     * @public
     * @param {boolean} disabled
     * @returns {void}
     */
    setDisabled(disabled) {
        this.disabled = disabled;
        this.slider.reactive = !disabled;
        this.opacity = disabled ? 127 : 255;
        if (disabled) {
            this.stopElapsedTimer();
            this.durationLabel.text = "00:00";
            this.elapsedLabel.text = "00:00";
            this.transition.set_duration(1);
            this.transition.stop();
            this.slider.value = 0;
        }
    }

    /**
     * @private
     * @returns {void}
     */
    startElapsedTimer() {
        this.stopElapsedTimer();
        this.elapsedTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (this._isDestroyed || this.disabled || !this.is_mapped() || !this.transition?.is_playing()) {
                this.elapsedTimerId = null;
                return GLib.SOURCE_REMOVE;
            }
            const elapsedMs = this.transition.get_elapsed_time() * this.rate;
            this.elapsedLabel.text = msToHHMMSS(elapsedMs);
            return GLib.SOURCE_CONTINUE;
        });
    }

    /**
     * @private
     * @returns {void}
     */
    stopElapsedTimer() {
        if (this.elapsedTimerId != null) {
            GLib.source_remove(this.elapsedTimerId);
            this.elapsedTimerId = null;
        }
    }

    /**
     * @private
     * @returns {void}
     */
    onDestroy() {
        this._isDestroyed = true;
        this.stopElapsedTimer();

        // Disconnect all signals connected with this as owner
        if (this.slider && typeof this.slider.disconnectObject === "function") {
            this.slider.disconnectObject(this);
        }

        if (this.transition) {
            this.transition.stop();
            if (typeof this.transition.disconnectObject === "function") {
                this.transition.disconnectObject(this);
            }
        }

        // Clean up resources
        if (this.slider && typeof this.slider.remove_transition === "function") {
            this.slider.remove_transition("progress");
        }
    }
}
const GMenuSlider = GObject.registerClass(
    {
        GTypeName: "MenuSlider",
        Signals: {
            seeked: {
                param_types: [GObject.TYPE_INT],
            },
        },
    },
    MenuSlider,
);

export default GMenuSlider;
