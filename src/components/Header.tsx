'use client';

import Link from 'next/link';
import Image from 'next/image';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { FiMoon, FiSun } from 'react-icons/fi';
import { supabase } from '@/lib/supabaseClient';

const MenuIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
  </svg>
);
const CloseIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
  </svg>
);

export const Header = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isAuthed, setIsAuthed] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const navLinks = [
    { name: 'Home', href: '/', desc: 'Back to homepage' },
    { name: 'Programs', href: '/programs', desc: 'All learning programs' },
    { name: 'Skill Up', href: '/skill-up', desc: 'Master new skills' },
    { name: 'Resources', href: '/resources', desc: 'Downloadable resources' },
    { name: 'Payments', href: '/payment', desc: 'Make a payment' },
    { name: 'About', href: '/about', desc: 'Learn about us' },
    { name: 'Quick Guide', href: '/quick-guide', desc: 'Help & Tips' },
  ];

  const applyTheme = useCallback((dark: boolean) => {
    setIsDark(dark);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', dark);
    }
    try {
      window.localStorage.setItem('mubeen-theme', dark ? 'dark' : 'light');
    } catch {}
  }, []);

  const syncUserProfile = useCallback(async (uid: string | null) => {
    setUserId(uid);
    if (!uid) {
      setIsAdmin(false);
      return;
    }
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, dark_mode')
      .eq('id', uid)
      .maybeSingle();
    const role = (profile as { role?: string; dark_mode?: boolean } | null)?.role;
    setIsAdmin(role === 'admin' || role === 'super_admin');
    if (typeof (profile as any)?.dark_mode === 'boolean') {
      applyTheme((profile as any).dark_mode === true);
    }
  }, [applyTheme]);

  useGSAP(() => {
    gsap.to('.mobile-menu', {
      clipPath: isMenuOpen ? 'circle(150% at top right)' : 'circle(0% at top right)',
      duration: 0.55,
      ease: 'power3.inOut',
    });
    gsap.fromTo(
      '.mobile-nav-link',
      { y: 20, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.35, stagger: 0.05, delay: 0.12, paused: !isMenuOpen }
    );
  }, { scope: container, dependencies: [isMenuOpen] });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      setIsDark(document.documentElement.classList.contains('dark'));
    }

    const init = async () => {
      const { data } = await supabase.auth.getSession();
      const session = (data as { session: unknown } | undefined)?.session as { user?: { id: string } } | null;
      setIsAuthed(!!session);
      await syncUserProfile(session?.user?.id ?? null);
    };
    init();

    const { data: sub } = supabase.auth.onAuthStateChange((_event: unknown, session: any) => {
      const uid = session?.user?.id ?? null;
      setIsAuthed(!!uid);
      void syncUserProfile(uid);
    });
    return () => { sub.subscription?.unsubscribe?.(); };
  }, [syncUserProfile]);

  // Focus trap + body scroll lock for mobile menu
  useEffect(() => {
    const focusableSelector = 'a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])';
    if (isMenuOpen) {
      previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
      document.body.style.overflow = 'hidden';
      setTimeout(() => {
        const first = menuRef.current?.querySelector<HTMLElement>(focusableSelector);
        first?.focus();
      });
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setIsMenuOpen(false);
          return;
        }
        if (e.key === 'Tab') {
          const focusables = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(focusableSelector) ?? []);
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          } else if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        }
      };
      document.addEventListener('keydown', onKeyDown);
      return () => {
        document.body.style.overflow = '';
        document.removeEventListener('keydown', onKeyDown);
      };
    } else {
      document.body.style.overflow = '';
      (previouslyFocusedRef.current ?? menuButtonRef.current)?.focus?.();
    }
  }, [isMenuOpen]);

  const toggleDark = async () => {
    const next = !isDark;
    applyTheme(next);
    if (userId) {
      await supabase.from('profiles').update({ dark_mode: next }).eq('id', userId);
    }
  };

  const toggleMenu = () => setIsMenuOpen((v) => !v);
  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/';
  };

  return (
    <div ref={container}>
      <header className="site-header sticky top-0 z-50 w-full border-b border-[hsl(var(--border))] bg-[hsl(var(--card))]/85 backdrop-blur-md">
        <div className="container-page flex items-center justify-between gap-4 py-3">
          <Link href="/" className="flex items-center gap-2.5 shrink-0 no-underline hover:no-underline">
            <Image src="/logo.png" alt="Mubeen Academy Logo" width={140} height={40} priority={true} className="h-9 sm:h-10 w-auto" />
            <span className="text-lg sm:text-xl font-bold font-heading text-[hsl(var(--foreground))] whitespace-nowrap">
              Mubeen Academy
            </span>
          </Link>

          <div className="hidden lg:flex items-center gap-5">
            <nav className="flex items-center gap-5" aria-label="Main navigation">
              {navLinks.map((link) => (
                <Link
                  key={link.name}
                  href={link.href}
                  title={link.desc}
                  className="group text-sm text-[hsl(var(--foreground))] font-semibold no-underline hover:no-underline whitespace-nowrap"
                >
                  <span className="bg-left-bottom bg-gradient-to-r from-[hsl(var(--primary))] to-[hsl(var(--primary))] bg-[length:0%_2px] bg-no-repeat group-hover:bg-[length:100%_2px] transition-all duration-300 ease-out pb-0.5">
                    {link.name}
                  </span>
                </Link>
              ))}
            </nav>

            <div className="flex items-center gap-2 pl-2 border-l border-[hsl(var(--border))]">
              <button
                type="button"
                onClick={toggleDark}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Light mode' : 'Dark mode'}
                className="btn-ghost p-2 rounded-full"
              >
                {isDark ? <FiSun className="h-4 w-4" /> : <FiMoon className="h-4 w-4" />}
              </button>

              {!isAuthed ? (
                <>
                  <Link href="/login" className="btn-outline no-underline hover:no-underline whitespace-nowrap">Log in</Link>
                  <Link href="/login?mode=signup" className="btn-primary no-underline hover:no-underline whitespace-nowrap">Create Account</Link>
                </>
              ) : (
                <>
                  {isAdmin && (
                    <Link href="/admin" className="btn-primary no-underline hover:no-underline whitespace-nowrap">Admin</Link>
                  )}
                  <Link href="/dashboard" className="btn-outline no-underline hover:no-underline whitespace-nowrap">Dashboard</Link>
                  <button type="button" onClick={handleLogout} className="btn-ghost whitespace-nowrap">Sign out</button>
                </>
              )}
            </div>
          </div>

          <div className="flex lg:hidden items-center gap-1">
            <button
              type="button"
              onClick={toggleDark}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] transition-colors"
            >
              {isDark ? <FiSun className="h-5 w-5" /> : <FiMoon className="h-5 w-5" />}
            </button>
            <button
              ref={menuButtonRef}
              type="button"
              onClick={toggleMenu}
              aria-label={isMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={isMenuOpen}
              aria-controls="mobile-menu"
              className="p-2 text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] transition-colors z-50"
            >
              {isMenuOpen ? <CloseIcon className="h-6 w-6" /> : <MenuIcon className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </header>

      <div
        id="mobile-menu"
        role="dialog"
        aria-modal="true"
        aria-hidden={!isMenuOpen}
        ref={menuRef}
        className={`${isMenuOpen ? 'pointer-events-auto' : 'pointer-events-none'} mobile-menu fixed inset-0 z-40 overflow-y-auto bg-[hsl(var(--background))]/95 backdrop-blur-lg [clip-path:circle(0%_at_top_right)]`}
      >
        <div className="relative z-10 container-page min-h-full flex flex-col items-center justify-center py-24">
          <nav className="flex flex-col items-center space-y-5" aria-label="Mobile navigation">
            {navLinks.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                onClick={() => setIsMenuOpen(false)}
                className="mobile-nav-link text-2xl sm:text-3xl font-extrabold text-[hsl(var(--foreground))] no-underline hover:text-[hsl(var(--primary))]"
              >
                {link.name}
              </Link>
            ))}
          </nav>
          {!isAuthed ? (
            <div className="mt-10 flex flex-col sm:flex-row items-center gap-3 w-full max-w-xs">
              <Link href="/login" onClick={() => setIsMenuOpen(false)} className="mobile-nav-link btn-outline w-full py-3 text-base no-underline">Log in</Link>
              <Link href="/login?mode=signup" onClick={() => setIsMenuOpen(false)} className="mobile-nav-link btn-primary w-full py-3 text-base no-underline">Create Account</Link>
            </div>
          ) : (
            <div className="mt-10 flex flex-col items-center gap-3 w-full max-w-xs">
              {isAdmin && (
                <Link href="/admin" onClick={() => setIsMenuOpen(false)} className="mobile-nav-link btn-primary w-full py-3 text-base no-underline">Admin Panel</Link>
              )}
              <Link href="/dashboard" onClick={() => setIsMenuOpen(false)} className="mobile-nav-link btn-outline w-full py-3 text-base no-underline">My Dashboard</Link>
              <Link href="/dashboard/settings" onClick={() => setIsMenuOpen(false)} className="mobile-nav-link btn-outline w-full py-3 text-base no-underline">Account Settings</Link>
              <button type="button" onClick={() => { setIsMenuOpen(false); handleLogout(); }} className="mobile-nav-link btn-ghost w-full py-3 text-base">Sign out</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
