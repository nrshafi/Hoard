import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { BookOpenIcon, LogOutIcon, MenuIcon, SearchIcon, UserIcon } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { Separator } from '~/components/ui/separator';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '~/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { ThemeToggle } from '~/components/theme-toggle';
import { cn } from '~/lib/utils';

export interface ShellViewer {
  name: string;
  role: 'owner' | 'member';
}

export interface AppShellProps {
  /** The signed-in user, or null when signed out. Fed from the session by the root route later. */
  viewer: ShellViewer | null;
  /** Called by the user menu's "Sign out". Wired to the auth client later. */
  onSignOut?: () => void;
  /** Reader-style pages: no page padding and the content area fills the viewport below the top bar. */
  fullBleed?: boolean;
  children: ReactNode;
}

const NAV = [
  { to: '/', label: 'Notes', exact: true, ownerOnly: false },
  { to: '/blog', label: 'Blog', exact: false, ownerOnly: false },
  { to: '/library', label: 'Library', exact: false, ownerOnly: false },
  { to: '/admin', label: 'Admin', exact: false, ownerOnly: true },
] as const;

function SearchBox({ className, onSubmitted }: { className?: string; onSubmitted?: () => void }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    void navigate({ to: '/search', search: { q: query } });
    onSubmitted?.();
  }

  return (
    <form role="search" onSubmit={onSubmit} className={cn('relative', className)}>
      <label htmlFor="global-search" className="sr-only">
        Search notes and books
      </label>
      <SearchIcon
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        id="global-search"
        type="search"
        name="q"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search…"
        autoComplete="off"
        className="h-8 pl-8"
      />
    </form>
  );
}

function UserMenu({ viewer, onSignOut }: { viewer: ShellViewer | null; onSignOut?: () => void }) {
  if (!viewer) {
    return (
      <Button variant="outline" size="sm" render={<Link to="/login" />}>
        Sign in
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="max-w-40 gap-1.5" />}>
        <UserIcon aria-hidden="true" />
        <span className="truncate">{viewer.name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <div className="px-2 py-1.5 text-xs text-muted-foreground">
          Signed in as {viewer.role === 'owner' ? 'owner' : 'member'}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onSignOut}>
          <LogOutIcon aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const navLinkClass =
  'rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';
const navActiveProps = { className: 'bg-muted text-foreground', 'aria-current': 'page' as const };

export function AppShell({ viewer, onSignOut, fullBleed = false, children }: AppShellProps) {
  const [navOpen, setNavOpen] = useState(false);
  const items = NAV.filter((i) => !i.ownerOnly || viewer?.role === 'owner');

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-2 px-3 sm:gap-4 sm:px-4">
          <Sheet open={navOpen} onOpenChange={setNavOpen}>
            <SheetTrigger
              render={<Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu" />}
            >
              <MenuIcon aria-hidden="true" />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 max-w-[85vw] gap-0 p-0">
              <SheetHeader className="border-b p-4">
                <SheetTitle className="font-serif text-lg">Hoard</SheetTitle>
                <SheetDescription className="sr-only">Site navigation</SheetDescription>
              </SheetHeader>
              <div className="p-4">
                <SearchBox onSubmitted={() => setNavOpen(false)} />
              </div>
              <Separator />
              <nav aria-label="Main" className="flex flex-col gap-1 p-2">
                {items.map((item) => (
                  <SheetClose
                    key={item.to}
                    render={
                      <Link
                        to={item.to}
                        activeOptions={{ exact: item.exact }}
                        activeProps={navActiveProps}
                        className={cn(navLinkClass, 'px-3 py-2.5 text-base')}
                      />
                    }
                  >
                    {item.label}
                  </SheetClose>
                ))}
              </nav>
            </SheetContent>
          </Sheet>

          <Link to="/" className="flex items-center gap-2 font-serif text-lg font-semibold tracking-tight">
            <BookOpenIcon className="size-5 text-primary" aria-hidden="true" />
            Hoard
          </Link>

          <nav aria-label="Main" className="ml-2 hidden items-center gap-0.5 md:flex">
            {items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.exact }}
                activeProps={navActiveProps}
                className={navLinkClass}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <SearchBox className="ml-auto hidden w-full max-w-xs md:block" />
          <div className="ml-auto flex items-center gap-1 md:ml-0">
            <ThemeToggle />
            <UserMenu viewer={viewer} onSignOut={onSignOut} />
          </div>
        </div>
      </header>

      <main
        id="main"
        tabIndex={-1}
        className={cn(
          'flex-1 outline-none',
          fullBleed
            ? 'flex h-[calc(100dvh-3.5rem)] min-h-0 flex-col'
            : 'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8',
        )}
      >
        {children}
      </main>
    </div>
  );
}
