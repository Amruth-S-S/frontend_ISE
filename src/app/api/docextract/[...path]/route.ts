import { NextRequest, NextResponse } from 'next/server';
import { ensureLongFetchTimeouts } from '../../tally/undiciTimeout';

// Proxy for the document-extraction service ("Doc To Data" tab).
// Runs server-side so the API key never reaches the browser and CORS doesn't apply.
const DOC_BASE = process.env.DOC_EXTRACT_API_BASE_URL || '';
const DOC_API_KEY = process.env.DOC_EXTRACT_API_KEY || '';
ensureLongFetchTimeouts(); // extraction is synchronous and can take a while per file

// Only the endpoints the UI uses are forwarded.
const ALLOWED = [/^documents$/, /^documents\/bulk$/, /^documents\/[^/]+\/approve$/, /^documents\/[^/]+\/fields\/[^/]+$/, /^review-queue$/, /^export\.xlsx$/];
// DELETE is only allowed on a single document: /documents/{document_id}
const ALLOWED_DELETE = [/^documents\/(?!bulk$)[^/]+$/];

async function forward(req: NextRequest, path: string[]) {
  const joined = path.map(encodeURIComponent).join('/');
  if (!DOC_BASE) return NextResponse.json({ detail: 'DOC_EXTRACT_API_BASE_URL is not set' }, { status: 500 });
  const allowList = req.method === 'DELETE' ? ALLOWED_DELETE : ALLOWED;
  if (!allowList.some(re => re.test(path.join('/')))) return NextResponse.json({ detail: 'Not found' }, { status: 404 });

  const headers: Record<string, string> = { 'x-api-key': DOC_API_KEY, Accept: req.headers.get('accept') || 'application/json' };
  const contentType = req.headers.get('content-type');
  if (contentType) headers['content-type'] = contentType; // keeps the multipart boundary intact

  try {
    const res = await fetch(`${DOC_BASE}/${joined}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.arrayBuffer(),
    });
    // Pass bytes through untouched so binary replies (the Excel export) aren't corrupted
    const body = await res.arrayBuffer();
    const out: Record<string, string> = { 'content-type': res.headers.get('content-type') || 'application/json' };
    const disposition = res.headers.get('content-disposition');
    if (disposition) out['content-disposition'] = disposition;
    return new NextResponse(body, { status: res.status, headers: out });
  } catch {
    return NextResponse.json({ detail: 'Could not reach the document extraction service' }, { status: 502 });
  }
}

type Ctx = { params: Promise<{ path: string[] }> };

export async function GET(req: NextRequest, { params }: Ctx) { return forward(req, (await params).path); }
export async function POST(req: NextRequest, { params }: Ctx) { return forward(req, (await params).path); }
export async function PATCH(req: NextRequest, { params }: Ctx) { return forward(req, (await params).path); }
export async function DELETE(req: NextRequest, { params }: Ctx) { return forward(req, (await params).path); }
