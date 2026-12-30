type BookingSelectionDetailsProps = {
  labels: { service: string; duration: string; date: string };
  service: string;
  duration: string;
  date: string;
  framed?: boolean;
  compact?: boolean;
};

export default function BookingSelectionDetails({ labels, service, duration, date, framed = false, compact = false }: BookingSelectionDetailsProps) {
  if (compact) {
    return (
      <dl className="text-sm">
        <div className="border-b border-line py-4">
          <dt className="sr-only">{labels.service}</dt>
          <dd className="font-semibold text-ink [overflow-wrap:anywhere]">{service}</dd>
          <dt className="sr-only">{labels.duration}</dt>
          <dd className="mt-1 text-xs text-ink-muted">{duration}</dd>
        </div>
        <div className="py-4">
          <dt className="text-xs text-ink-muted">{labels.date}</dt>
          <dd className="mt-1 font-medium text-ink [overflow-wrap:anywhere]">{date}</dd>
        </div>
      </dl>
    );
  }

  return (
    <dl className={`text-sm ${framed ? "rounded-card border border-line bg-surface px-4" : ""}`}>
      {[
        { label: labels.service, value: service },
        { label: labels.duration, value: duration },
        { label: labels.date, value: date },
      ].map(({ label, value }) => (
        <div className="flex justify-between gap-3 border-b border-line py-4 last:border-b-0" key={label}>
          <dt className="text-ink-muted">{label}</dt>
          <dd className="min-w-0 text-right font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
