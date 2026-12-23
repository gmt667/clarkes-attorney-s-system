<?php
// Passes every visit to the office system running on this server (node server/index.js on PORT).
// For cPanel hosts that run PHP but refuse proxy rules ([P]) in .htaccess.
// Put this file, .htaccess and .user.ini from this folder into the subdomain's folder.
// Nothing is stored here: it only forwards requests and answers.

$PORT = 3010; // the PORT in the office system's .env

while (ob_get_level()) ob_end_clean();
@ini_set('zlib.output_compression', '0');
set_time_limit(300);

$method = $_SERVER['REQUEST_METHOD'];
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
$type = $_SERVER['CONTENT_TYPE'] ?? '';
$multipart = stripos($type, 'multipart/form-data') === 0;

// PHP has usually already unpacked uploaded files; they are packed up again for the office system.
$rebuild = $multipart && (count($_FILES) > 0 || count($_POST) > 0);
if ($rebuild) {
  $body = [];
  foreach ($_POST as $k => $v) if (is_string($v)) $body[$k] = $v;
  foreach ($_FILES as $k => $f) {
    if (!is_string($f['name'])) continue;
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE) {
      http_response_code(400);
      header('Content-Type: application/json');
      echo json_encode(['error' => 'Please correct the errors below.', 'errors' => ['file' => 'The file is larger than this server accepts. Ask for upload_max_filesize to be raised to 30M.']]);
      exit;
    }
    if ($f['error'] === UPLOAD_ERR_OK) $body[$k] = new CURLFile($f['tmp_name'], $f['type'] ?: 'application/octet-stream', $f['name']);
  }
} else {
  $body = file_get_contents('php://input');
}

$headers = ['Expect:'];
$skip = ['host', 'content-length', 'connection', 'expect', 'transfer-encoding', 'accept-encoding', 'te', 'upgrade', 'proxy-connection'];
foreach (getallheaders() as $name => $value) {
  $l = strtolower($name);
  if (in_array($l, $skip, true) || strpos($l, 'x-forwarded-') === 0) continue;
  if ($l === 'content-type' && $rebuild) continue; // a new boundary is made for the repacked upload
  $headers[] = $name . ': ' . $value;
}
$headers[] = 'X-Forwarded-Host: ' . $_SERVER['HTTP_HOST'];
$headers[] = 'X-Forwarded-Proto: ' . ($https ? 'https' : 'http');
$headers[] = 'X-Forwarded-For: ' . $_SERVER['REMOTE_ADDR'];

$ch = curl_init('http://127.0.0.1:' . $PORT . $_SERVER['REQUEST_URI']);
curl_setopt_array($ch, [
  CURLOPT_CUSTOMREQUEST => $method,
  CURLOPT_HTTPHEADER => $headers,
  CURLOPT_FOLLOWLOCATION => false,
  CURLOPT_CONNECTTIMEOUT => 5,
  CURLOPT_TIMEOUT => 300,
  CURLOPT_HEADERFUNCTION => function ($ch, $line) {
    $t = trim($line);
    if (preg_match('#^HTTP/\S+\s+(\d{3})#', $t, $m)) { http_response_code((int) $m[1]); return strlen($line); }
    if ($t === '' || strpos($t, ':') === false) return strlen($line);
    $name = strtolower(trim(substr($t, 0, strpos($t, ':'))));
    if (!in_array($name, ['transfer-encoding', 'connection', 'keep-alive', 'content-length'], true)) header($t, $name !== 'set-cookie');
    return strlen($line);
  },
  CURLOPT_WRITEFUNCTION => function ($ch, $data) { echo $data; return strlen($data); },
]);
if ($method === 'HEAD') curl_setopt($ch, CURLOPT_NOBODY, true);
elseif ($method !== 'GET') curl_setopt($ch, CURLOPT_POSTFIELDS, $body);

if (curl_exec($ch) === false) {
  http_response_code(502);
  header('Content-Type: text/html; charset=utf-8');
  header('Retry-After: 60');
  echo '<!doctype html><meta charset="utf-8"><title>Starting</title><body style="font:16px system-ui;margin:40px">'
    . '<h1>The office system is starting</h1><p>Please try again in a minute.</p></body>';
}
curl_close($ch);
