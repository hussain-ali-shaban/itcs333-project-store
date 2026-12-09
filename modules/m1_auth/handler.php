<?php
declare(strict_types=1);

$rest = $GLOBALS['__route']['rest'] ?? '';
$method = http_method();
$pdo = db();

function m1_find_user(PDO $pdo, string $username): ?array
{
    $stmt = $pdo->prepare('SELECT id, username, password_hash, is_admin FROM users WHERE username = ?');
    $stmt->execute([$username]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function m1_public_user(array $user): array
{
    return [
        'id' => (int) $user['id'],
        'username' => $user['username'],
        'is_admin' => (int) $user['is_admin'],
    ];
}

switch (true) {
    case $method === 'POST' && $rest === '/register': {
        $body = json_body();
        $username = trim((string) ($body['username'] ?? ''));
        $password = (string) ($body['password'] ?? '');
        $isAdmin = !empty($body['is_admin']) ? 1 : 0;

        $fields = [];
        if ($username === '') {
            $fields['username'] = 'required';
        } elseif (strlen($username) > 50) {
            $fields['username'] = 'max 50 characters';
        }
        if ($password === '') {
            $fields['password'] = 'required';
        }
        if ($fields) {
            send_error(422, 'VALIDATION', ['fields' => $fields]);
        }

        if (m1_find_user($pdo, $username)) {
            send_error(409, 'USERNAME_TAKEN');
        }

        $id = db_insert_and_get_id($pdo, 'users', [
            'username' => $username,
            'password_hash' => password_hash($password, PASSWORD_BCRYPT),
            'is_admin' => $isAdmin,
        ]);

        send_json(201, [
            'id' => $id,
            'username' => $username,
            'is_admin' => $isAdmin,
        ]);
    }

    case $method === 'POST' && $rest === '/login': {
        $body = json_body();
        $username = trim((string) ($body['username'] ?? ''));
        $password = (string) ($body['password'] ?? '');

        $user = $username !== '' ? m1_find_user($pdo, $username) : null;
        if (!$user || !password_verify($password, $user['password_hash'])) {
            send_error(401, 'INVALID_CREDENTIALS');
        }

        session_regenerate_id(true);
        $_SESSION['user_id'] = (int) $user['id'];
        $_SESSION['username'] = $user['username'];

        send_json(200, m1_public_user($user) + ['token' => session_id()]);
    }

    case $method === 'POST' && $rest === '/logout': {
        $_SESSION = [];
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
        }
        send_json(200, ['ok' => true]);
    }

    case $method === 'GET' && $rest === '/me': {
        if (empty($_SESSION['user_id'])) {
            send_error(401, 'AUTH_REQUIRED');
        }

        $stmt = $pdo->prepare('SELECT id, username, is_admin FROM users WHERE id = ?');
        $stmt->execute([(int) $_SESSION['user_id']]);
        $user = $stmt->fetch();

        if (!$user) {
            send_error(401, 'AUTH_REQUIRED');
        }

        send_json(200, m1_public_user($user));
    }

    default:
        send_error(404, 'NOT_FOUND');
}