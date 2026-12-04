// Host input manager: keyboard fallback (WASD & Arrows) + HTML5 Gamepad API (P1..P4)

const EMPTY_INPUT = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    drift: false,
    respawn: false,
    steer: 0,
};

export class InputManager {
    constructor() {
        this.k = {};
        window.addEventListener('keydown', (e) => { this.k[e.code] = true; });
        window.addEventListener('keyup',   (e) => { this.k[e.code] = false; });
    }

    getKeyboardForSlot(slotIndex) {
        if (slotIndex === 0) {
            const left = !!this.k.KeyA;
            const right = !!this.k.KeyD;
            return {
                forward: !!this.k.KeyW,
                backward: !!this.k.KeyS,
                left,
                right,
                drift: !!this.k.ShiftLeft || !!this.k.KeyS,
                respawn: !!this.k.KeyR,
                steer: (left ? 1 : 0) - (right ? 1 : 0),
            };
        }
        if (slotIndex === 1) {
            const left = !!this.k.ArrowLeft;
            const right = !!this.k.ArrowRight;
            return {
                forward: !!this.k.ArrowUp,
                backward: !!this.k.ArrowDown,
                left,
                right,
                drift: !!this.k.Space || !!this.k.ArrowDown,
                respawn: !!this.k.Slash,
                steer: (left ? 1 : 0) - (right ? 1 : 0),
            };
        }
        return EMPTY_INPUT;
    }

    getGamepadForSlot(slotIndex) {
        if (!navigator.getGamepads) return EMPTY_INPUT;
        const pads = navigator.getGamepads();
        const pad = pads && pads[slotIndex];
        if (!pad) return EMPTY_INPUT;

        const axisX = Math.abs(pad.axes[0] || 0) > 0.14 ? -(pad.axes[0] || 0) : 0;
        const dpadLeft = !!(pad.buttons[14] && pad.buttons[14].pressed);
        const dpadRight = !!(pad.buttons[15] && pad.buttons[15].pressed);
        const steer = dpadLeft ? 1 : dpadRight ? -1 : axisX;

        const gas = !!(pad.buttons[7]?.pressed || pad.buttons[0]?.pressed);     // RT or A/Cross
        const brake = !!(pad.buttons[6]?.pressed || pad.buttons[2]?.pressed);   // LT or X/Square
        const drift = !!(pad.buttons[5]?.pressed || pad.buttons[1]?.pressed);   // RB or B/Circle
        const respawn = !!(pad.buttons[3]?.pressed);                            // Y/Triangle

        return {
            forward: gas,
            backward: brake,
            left: steer > 0.15,
            right: steer < -0.15,
            drift,
            respawn,
            steer,
        };
    }

    mergeInputs(phoneInput, slotIndex) {
        const kb = this.getKeyboardForSlot(slotIndex);
        const gp = this.getGamepadForSlot(slotIndex);

        const steer = Math.abs(phoneInput.steer) > 0.05
            ? phoneInput.steer
            : Math.abs(gp.steer) > 0.05
                ? gp.steer
                : kb.steer;

        return {
            forward:  !!(phoneInput.forward || kb.forward || gp.forward),
            backward: !!(phoneInput.backward || kb.backward || gp.backward),
            left:     !!(phoneInput.left || kb.left || gp.left),
            right:    !!(phoneInput.right || kb.right || gp.right),
            drift:    !!(phoneInput.drift || kb.drift || gp.drift),
            respawn:  !!(phoneInput.respawn || kb.respawn || gp.respawn),
            steer,
        };
    }
}
