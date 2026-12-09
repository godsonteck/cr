import React, { useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { 
  Lock, 
  ArrowRight, 
  Eye, 
  EyeOff,
  Mail
} from 'lucide-react';
import logoImg from '../../assets/logo-optimized.jpeg';

interface AdminLoginProps {
  onSuccess: () => void;
  mode?: 'admin' | 'pos';
}



export const AdminLoginView: React.FC<AdminLoginProps> = ({ onSuccess, mode = 'admin' }) => {
  const { loginAdmin, storeSettings } = useStore();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }
    if (!pin.trim()) {
      setError('Please enter your admin PIN.');
      return;
    }

    setIsLoading(true);
    setError(null);

    const cleanEmail = email.trim().toLowerCase();

    try {
      const success = await loginAdmin(pin.trim(), '', 'Super Admin', cleanEmail);
      if (success) {
        showToast('Signed in successfully. Welcome back!');
        onSuccess();
      } else {
        setError('Incorrect email or PIN. Please try again.');
      }
    } catch {
      setError('Unable to sign in. Please check your details and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="admin-portal-canvas admin-login-page min-h-screen grid place-items-center p-5 font-sans transition-colors duration-200">
        <section className="admin-login-shell w-full max-w-md p-3">
          <div className="admin-login-form p-7 sm:p-9 space-y-7">
          
          {/* Brand Header */}
          <div className="text-center space-y-3">
            <div className="admin-login-logo h-20 w-20 p-2 mx-auto mb-3" aria-hidden="true">
              <img 
                src={storeSettings.storeLogo || logoImg} 
                onError={(event) => { (event.currentTarget as HTMLImageElement).src = logoImg; }} 
                alt={storeSettings.storeName} 
                className="w-full h-full rounded-full object-cover" 
              />
            </div>
            <div>
              <h1 className="admin-login-title text-2xl sm:text-3xl font-serif font-bold tracking-tight mt-1">
                {mode === 'pos' ? 'POS terminal login' : 'Admin Portal Login'}
              </h1>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            
            <div>
              <label className="admin-login-label block text-xs font-bold mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="admin-login-field-icon w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  autoFocus
                  autoComplete="username"
                  value={email}
                  onChange={e => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter your admin email"
                  className="neu-input pl-10 pr-4 py-3"
                />
              </div>
            </div>

            <div>
              <label className="admin-login-label block text-xs font-bold mb-1.5">
                Admin PIN
              </label>
              <div className="relative">
                <Lock className="admin-login-field-icon w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={pin}
                  onChange={e => {
                    setPin(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter your admin PIN"
                  className="neu-input pl-10 pr-11 py-3 font-mono tracking-wider"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="admin-login-password-toggle absolute right-3.5 top-1/2 -translate-y-1/2 transition-colors p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="admin-login-error p-3.5 text-xs font-semibold flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="clay-btn-primary w-full py-3.5 text-xs font-bold uppercase tracking-wider mt-2"
            >
              {isLoading ? (
                <span>Signing In...</span>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Log In</span>
                  <ArrowRight className="w-4 h-4 ml-1" />
                </>
              )}
            </button>
          </form>

          </div>
        </section>
    </main>
  );
};
