const HISTORY_LIMIT = 100;

interface Revision<T> {
  value: string;
  selection: T;
}

export class DraftHistory<T> {
  private readonly previous: Revision<T>[] = [];
  private readonly next: Revision<T>[] = [];

  get canUndo(): boolean { return this.previous.length > 0; }
  get canRedo(): boolean { return this.next.length > 0; }

  record(before: Revision<T>, after: string): boolean {
    if (before.value === after) return false;
    if (this.previous.length === HISTORY_LIMIT) this.previous.shift();
    this.previous.push(before);
    this.next.length = 0;
    return true;
  }

  undo(current: Revision<T>): Revision<T> | undefined {
    const revision = this.previous.pop();
    if (revision) this.next.push(current);
    return revision;
  }

  redo(current: Revision<T>): Revision<T> | undefined {
    const revision = this.next.pop();
    if (revision) this.previous.push(current);
    return revision;
  }
}
