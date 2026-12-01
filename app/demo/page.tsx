import PageHeader from "../components/page-header";
import { DEMO_CAPACITY, DEMO_FOLLOW_UP, DEMO_GUESTS } from "@/lib/demo";
import DemoFlow from "./demo-flow";

export const metadata = { title: "Guided demo | Basil & Brass Headcount" };

export default function DemoPage() {
  const guests = DEMO_GUESTS.map((g) => ({ guestId: String(g.guest_id), name: String(g.name), vip: g.vip === "Yes", reply: g.reply, note: g.note }));
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        crumbs={[["New event", "/"]]}
        title="Guided demo"
        sub="The whole RSVP flow in about two minutes. Sample guests use test addresses, so nobody is actually emailed."
      />
      <DemoFlow guests={guests} followUp={DEMO_FOLLOW_UP} capacity={DEMO_CAPACITY} />
    </div>
  );
}
