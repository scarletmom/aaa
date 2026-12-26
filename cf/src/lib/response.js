export function reply(status, result, data, httpStatus = status || 500, via) {
  return Response.json(
    { status, result, ...(via && { via }), data },
    { status: httpStatus, headers: { "cache-control": "no-store" } }
  );
}
