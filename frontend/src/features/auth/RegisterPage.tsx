import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppApiError, isDemoMode } from '../../api/client';
import { BrandMark } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorBanner } from '../../components/ui/Feedback';
import { TextField } from '../../components/ui/Field';
import { useAuth } from '../../hooks/useAuth';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!name.trim() || !email.trim() || !password.trim()) {
      setError('Action needed: fill in your name, email address, and password.');
      return;
    }

    if (password.length < 8) {
      setError('Action needed: choose a password with at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password });
      navigate('/documents', { replace: true });
    } catch (err) {
      setError(
        err instanceof AppApiError
          ? err.message
          : 'Action needed: could not create your account. Try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[100svh] w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="animate-page-enter flex flex-col gap-6">
        <div className="flex flex-col items-start gap-3">
          <div className="flex items-center gap-3">
            <BrandMark size={44} />
            {isDemoMode() ? (
              <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-100 px-2.5 py-0.5 text-[12px] font-semibold text-blue-800">
                Demo Mode
              </span>
            ) : null}
          </div>
          <div>
            <h1 className="text-[28px] font-semibold tracking-tight text-blue-900">
              Create your account
            </h1>
            <p className="mt-1 text-[16px] text-blue-800">
              Start building your personal knowledge graph in Knovi-AI.
            </p>
          </div>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            {error ? <ErrorBanner message={error} /> : null}

            <TextField
              id="register-name"
              label="Full name"
              type="text"
              autoComplete="name"
              placeholder="Maya Patel"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />

            <TextField
              id="register-email"
              label="Email address"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />

            <TextField
              id="register-password"
              label="Password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              hint="Use 8 or more characters to protect your library."
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            <Button type="submit" size="lg" loading={submitting} className="mt-1 w-full">
              Create account
            </Button>
          </form>

          {isDemoMode() ? (
            <p className="mt-4 rounded-control bg-blue-50 px-3 py-2 text-[14px] text-blue-800">
              Demo mode is active: create any local account to explore Knovi-AI with sample data.
            </p>
          ) : null}
        </Card>

        <p className="text-[15px] text-blue-800">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-blue-600 underline underline-offset-4 hover:text-blue-800">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
