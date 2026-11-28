export default function Monitoring() {
  return <Placeholder title="Giám sát hệ thống" />;
}

function Placeholder({ title }: { title: string }) {
  return (
    <div>
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-2 text-slate-400">Trang này sẽ sớm được cập nhật.</p>
    </div>
  );
}
