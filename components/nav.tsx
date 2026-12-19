"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

type Props = { links: (readonly [href: string, label: string])[]; linkClass: string; activeClass: string; idleClass: string };

function Links({ links, linkClass, activeClass, idleClass, pathname }: Props & { pathname: string }) {
  // The longest match wins, so "/admin" is not marked while "/admin/key" is open.
  const active = links
    .map(([href]) => href)
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];
  return links.map(([href, label]) => (
    <Link key={href} href={href} aria-current={href === active ? "page" : undefined} className={`${linkClass} ${href === active ? activeClass : idleClass}`}>
      {label}
    </Link>
  ));
}

const LinksHere = (props: Props) => <Links {...props} pathname={usePathname()} />;

/** Links that mark the open page. The address is only known at request time on some pages, so there is a fallback. */
export const NavLinks = (props: Props) => (
  <Suspense fallback={<Links {...props} pathname="" />}>
    <LinksHere {...props} />
  </Suspense>
);
