import { defaultMailer, type Mailer } from "./mail";
import { readReply, type ReplyReader } from "./ai/read-reply";
import { defaultScheduler, type Scheduler } from "./scheduler";
import { checkDeliverable, type Deliverability } from "./deliverability";

/** Everything the engine talks to, in one place, so tests can swap in fakes (and a fake clock). */
export type Deps = {
  now: () => Date;
  mailer: Mailer;
  readReply: ReplyReader;
  scheduler: Scheduler;
  checkDeliverable: (email: string) => Promise<Deliverability>;
};

let current: Deps | null = null;

export function deps(): Deps {
  current ??= {
    now: () => new Date(),
    mailer: defaultMailer(),
    readReply,
    scheduler: defaultScheduler(),
    checkDeliverable,
  };
  return current;
}

export function setDeps(patch: Partial<Deps>) {
  current = { ...deps(), ...patch };
}

export function resetDeps() {
  current = null;
}
