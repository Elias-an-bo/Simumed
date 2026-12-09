import { NextResponse, type NextRequest } from "next/server";
import { SCHOOL_COOKIE } from "@/lib/escola/cookie";
import { SESSION_COOKIE, sessionSecret, verifySession } from "@/lib/auth/token";

/** Barreira do painel: sem sessão válida, vai para o login. Cada página/ação ainda confere com requireAdmin(). */
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path === "/area-da-escola" || path.startsWith("/area-da-escola/")) return schoolArea(req, path);
  if (path === "/admin/login") return NextResponse.next();
  const ok = await verifySession(req.cookies.get(SESSION_COOKIE)?.value, sessionSecret());
  if (!ok) {
    const url = req.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set("x-robots-tag", "noindex");
  return res;
}

/** Área da escola: tudo exige o cookie da escola, exceto a tela de entrada e o que há sob ela. */
async function schoolArea(req: NextRequest, path: string) {
  const open = path === "/area-da-escola/entrar" || path.startsWith("/area-da-escola/entrar/");
  if (!open) {
    const ok = await verifySession(req.cookies.get(SCHOOL_COOKIE)?.value, sessionSecret(), "escola");
    if (!ok) {
      const url = req.nextUrl.clone();
      url.pathname = "/area-da-escola/entrar";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }
  const res = NextResponse.next();
  res.headers.set("x-robots-tag", "noindex");
  return res;
}

export const config = { matcher: ["/admin/:path*", "/area-da-escola/:path*"] };
