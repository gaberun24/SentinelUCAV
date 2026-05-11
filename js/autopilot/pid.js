export class PID {
  constructor(kp, ki, kd, outMin = -Infinity, outMax = Infinity) {
    this.kp = kp;
    this.ki = ki;
    this.kd = kd;
    this.outMin = outMin;
    this.outMax = outMax;
    this.integral = 0;
    this.prevError = 0;
    this.initialized = false;
  }

  update(error, dt) {
    if (dt <= 0) return 0;

    if (!this.initialized) {
      this.prevError = error;
      this.initialized = true;
    }

    this.integral += error * dt;
    // Anti-windup: clamp integral
    const iMax = this.outMax / (this.ki || 1);
    this.integral = Math.max(-Math.abs(iMax), Math.min(Math.abs(iMax), this.integral));

    const derivative = (error - this.prevError) / dt;
    this.prevError = error;

    const output = this.kp * error + this.ki * this.integral + this.kd * derivative;
    return Math.max(this.outMin, Math.min(this.outMax, output));
  }

  reset() {
    this.integral = 0;
    this.prevError = 0;
    this.initialized = false;
  }
}
