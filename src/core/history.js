// Undo and redo over immutable values. Never mutate `value`; push a new one.
export class History {
  #past = [];
  #future = [];
  #limit;

  constructor(value, limit = 100) {
    this.value = value;
    this.#limit = limit;
  }

  get canUndo() {
    return this.#past.length > 0;
  }

  get canRedo() {
    return this.#future.length > 0;
  }

  push(value) {
    this.#past.push(this.value);
    if (this.#past.length > this.#limit) this.#past.shift();
    this.#future = [];
    this.value = value;
  }

  undo() {
    if (!this.canUndo) return false;
    this.#future.push(this.value);
    this.value = this.#past.pop();
    return true;
  }

  redo() {
    if (!this.canRedo) return false;
    this.#past.push(this.value);
    this.value = this.#future.pop();
    return true;
  }
}
