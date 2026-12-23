import { Link } from 'react-router-dom';
import { BrandMark } from '../../components/layout/AppShell';
import { Card } from '../../components/ui/Card';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-[100svh] max-w-xl flex-col justify-center px-5 py-12">
      <Card className="flex flex-col items-start gap-4 p-6">
        <BrandMark size={40} />
        <p className="font-mono-num text-[14px] font-medium text-blue-700">Error 404</p>
        <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">
          Page not found
        </h1>
        <p className="text-[16px] text-blue-800">
          We could not find that screen in Knovi-AI. Head back to your documents library to keep
          exploring.
        </p>
        <Link
          to="/documents"
          className="inline-flex min-h-[42px] items-center whitespace-nowrap rounded-control border border-blue-600 bg-blue-600 px-4 py-2 text-[15px] font-medium text-white hover:bg-blue-700"
        >
          Back to Documents
        </Link>
      </Card>
    </main>
  );
}
