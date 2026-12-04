// CNIMUN Racing configuration, ICE/TURN settings, car stats, and quality tiers

export const ICE_CONFIG = {
    // Default STUN servers work on most home Wi-Fi / direct networks.
    // IMPORTANT: For reliable play across symmetric mobile carrier NATs (4G/5G),
    // add a free TURN relay (e.g. Metered.ca Open Relay or self-hosted coturn) below.
    // See README.md ("TURN Server Setup") for step-by-step instructions.
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        // Example TURN placeholder — uncomment and fill with your Metered / coturn credentials:
        // {
        //     urls: 'turn:standard.relay.metered.ca:80',
        //     username: 'YOUR_TURN_USERNAME',
        //     credential: 'YOUR_TURN_CREDENTIAL',
        // },
        // {
        //     urls: 'turns:standard.relay.metered.ca:443?transport=tcp',
        //     username: 'YOUR_TURN_USERNAME',
        //     credential: 'YOUR_TURN_CREDENTIAL',
        // },
    ],
};

export const COLOR_PALETTE = [
    '#e83030', // Red
    '#3080e8', // Blue
    '#2ecc71', // Green
    '#f39c12', // Orange
    '#9b59b6', // Purple
    '#e91e63', // Pink
];

export const CAR_TYPES = {
    formula: {
        id: 'formula',
        label: 'Formula GP',
        modelKey: 'car_formula',
        topSpeed: 68,
        accel: 60,
        grip: 11.0,
        steerSpeed: 2.35,
        driftGrip: 3.3,
        mass: 1.0,
    },
    future: {
        id: 'future',
        label: 'Hyper GT',
        modelKey: 'car_future',
        topSpeed: 70,
        accel: 56,
        grip: 10.2,
        steerSpeed: 2.25,
        driftGrip: 3.0,
        mass: 1.05,
    },
    sports: {
        id: 'sports',
        label: 'Sports Coupe',
        modelKey: 'car_sports',
        topSpeed: 66,
        accel: 62,
        grip: 11.4,
        steerSpeed: 2.45,
        driftGrip: 3.4,
        mass: 1.1,
    },
    rally: {
        id: 'rally',
        label: 'Rally Hatch',
        modelKey: 'car_rally',
        topSpeed: 65,
        accel: 65,
        grip: 11.8,
        steerSpeed: 2.55,
        driftGrip: 3.6,
        mass: 1.15,
    },
};

export const CAR_TYPE_KEYS = Object.keys(CAR_TYPES);

// Tunable arcade physics constants (reported in README / Final Report)
export const TUNING = {
    FIXED_DT: 1 / 120,
    MAX_ACCUM_DT: 0.1,
    BRAKE_DECEL: 86,
    COAST_DECEL: 14,
    REVERSE_MAX_SPEED: 20,
    REVERSE_ACCEL: 34,
    REVERSE_PAUSE_SEC: 0.16,
    OFFROAD_SPEED_RATIO: 0.54,
    OFFROAD_COAST_MULT: 2.4,
    STEER_RAMP_UP: 8.0,
    STEER_RETURN: 13.0,
    MAX_LATERAL_ACCEL: 58,
    COUNTERSTEER_ASSIST: 0.35,
    UNDERSTEER_AT_TOP: 0.18,
    DRIFT_MIN_SPEED: 24,
    DRIFT_MIN_STEER: 0.25,
    DRIFT_YAW_MULT: 1.28,
    DRIFT_CHARGE_SMALL: 0.65,
    DRIFT_CHARGE_BIG: 1.45,
    BOOST_PAD_SPEED_MULT: 1.28,
    BOOST_PAD_DURATION: 1.15,
    MINI_TURBO_DURATION: 1.05,
    SUPER_TURBO_DURATION: 1.65,
    WALL_RESTITUTION: 0.18,
    WALL_TANGENT_LOSS: 0.08,
    WALL_COOLDOWN: 0.12,
    CAR_RESTITUTION: 0.45,
    RESPAWN_STUCK_SEC: 3.2,
    RESPAWN_INVULN_SEC: 1.8,
    CATCHUP_MAX_BONUS: 0.075, // 7.5% max speed/accel boost for last place
};

export const QUALITY_PRESETS = {
    low: {
        label: 'Low',
        maxDpr: 1.0,
        shadows: 'off',       // blob shadows only
        shadowSize: 0,
        treeDensity: 0.45,
        drawDistance: 360,
        particles: false,
        antialias: false,
    },
    medium: {
        label: 'Medium',
        maxDpr: 1.25,
        shadows: 'baked',     // static scenery baked once + car blob shadows
        shadowSize: 1024,
        treeDensity: 0.8,
        drawDistance: 540,
        particles: true,
        antialias: true,
    },
    high: {
        label: 'High',
        maxDpr: 1.5,
        shadows: 'realtime',  // 1 directional shadow pass per frame (never 4!)
        shadowSize: 2048,
        treeDensity: 1.0,
        drawDistance: 720,
        particles: true,
        antialias: true,
    },
};

export const NETWORK_CONFIG = {
    HEARTBEAT_MS: 50,         // 20 Hz controller input heartbeat
    WATCHDOG_MS: 500,         // Zero input if silent > 500ms
    PING_INTERVAL_MS: 1500,
    RECONNECT_DEAD_MS: 3200,  // Phone assumes dropped if no host pong for 3.2s
    MAX_MSG_PER_SEC: 80,      // Per-connection rate limit
    MAX_NAME_LEN: 12,
};
