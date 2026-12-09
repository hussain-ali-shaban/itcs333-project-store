<?php
declare(strict_types=1);

function m4_require_user(): int
{
    if (empty($_SESSION['user_id'])) {
        send_error(401, 'AUTH_REQUIRED');
    }
    return (int) $_SESSION['user_id'];
}

function m4_is_admin(PDO $pdo, int $userId): bool
{
    $stmt = $pdo->prepare('SELECT is_admin FROM users WHERE id = ?');
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    return $user && (int) $user['is_admin'] === 1;
}

function m4_find_order(PDO $pdo, int $orderId): ?array
{
    $stmt = $pdo->prepare('SELECT id, user_id, total, created_at FROM orders WHERE id = ?');
    $stmt->execute([$orderId]);
    $order = $stmt->fetch();
    if (!$order) {
        return null;
    }

    $stmt = $pdo->prepare('SELECT product_id, qty, unit_price FROM order_items WHERE order_id = ? ORDER BY id');
    $stmt->execute([$orderId]);
    $items = [];
    foreach ($stmt->fetchAll() as $item) {
        $items[] = [
            'product_id' => (int) $item['product_id'],
            'qty' => (int) $item['qty'],
            'unit_price' => (float) $item['unit_price'],
        ];
    }

    return [
        'id' => (int) $order['id'],
        'user_id' => (int) $order['user_id'],
        'total' => (float) $order['total'],
        'created_at' => $order['created_at'],
        'items' => $items,
    ];
}

function m4_checkout(PDO $pdo): void
{
    $userId = m4_require_user();

    try {
        $pdo->beginTransaction();

        $orderId = db_insert_and_get_id($pdo, 'orders', [
            'user_id' => $userId,
            'total' => 0,
            'created_at' => gmdate('Y-m-d\TH:i:s\Z'),
        ]);

        $stmt = $pdo->prepare(
            'SELECT c.id, c.product_id, c.qty
             FROM cart_items c JOIN products p ON p.id = c.product_id
             WHERE c.user_id = ? AND c.qty > 0 ORDER BY p.id, c.id'
        );
        $stmt->execute([$userId]);
        $lines = $stmt->fetchAll();
        if (!$lines) {
            $pdo->rollBack();
            send_error(400, 'CART_EMPTY');
        }

        $takeLine = $pdo->prepare('DELETE FROM cart_items WHERE id = ? AND qty = ?');
        $takeStock = $pdo->prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
        $readPrice = $pdo->prepare('SELECT price FROM products WHERE id = ?');
        $addItem = $pdo->prepare(
            'INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES (?, ?, ?, ?)'
        );
        $total = 0.0;
        foreach ($lines as $line) {
            $productId = (int) $line['product_id'];
            $qty = (int) $line['qty'];

            $takeLine->execute([(int) $line['id'], $qty]);
            if ($takeLine->rowCount() === 0) {
                $pdo->rollBack();
                send_error(400, 'CART_EMPTY');
            }

            $takeStock->execute([$qty, $productId, $qty]);
            if ($takeStock->rowCount() === 0) {
                $pdo->rollBack();
                send_error(409, 'INSUFFICIENT_STOCK', ['product_id' => $productId]);
            }

            $readPrice->execute([$productId]);
            $product = $readPrice->fetch();
            $price = (float) $product['price'];
            $addItem->execute([$orderId, $productId, $qty, $price]);
            $total += $price * $qty;
        }

        $setTotal = $pdo->prepare('UPDATE orders SET total = ? WHERE id = ?');
        $setTotal->execute([round($total, 2), $orderId]);

        $order = m4_find_order($pdo, $orderId);
        $pdo->commit();
        send_json(201, $order);
    } catch (PDOException $e) {
        $pdo->rollBack();
        send_error(500, 'SERVER_ERROR');
    }
}

function m4_list_orders(PDO $pdo): void
{
    $userId = m4_require_user();

    $stmt = $pdo->prepare('SELECT id, total, created_at FROM orders WHERE user_id = ? ORDER BY id');
    $stmt->execute([$userId]);
    $orders = [];
    foreach ($stmt->fetchAll() as $order) {
        $orders[] = [
            'id' => (int) $order['id'],
            'total' => (float) $order['total'],
            'created_at' => $order['created_at'],
        ];
    }
    send_json(200, ['data' => $orders]);
}

function m4_show_order(PDO $pdo, int $orderId): void
{
    $userId = m4_require_user();

    $order = m4_find_order($pdo, $orderId);
    if ($order === null) {
        send_error(404, 'NOT_FOUND');
    }
    if ($order['user_id'] !== $userId && !m4_is_admin($pdo, $userId)) {
        send_error(403, 'FORBIDDEN');
    }
    send_json(200, $order);
}

$rest = $GLOBALS['__route']['rest'] ?? '';
$method = http_method();

try {
    $pdo = db();

    switch (true) {
        case $method === 'POST' && $rest === '':
            m4_checkout($pdo);
            break;

        case $method === 'GET' && $rest === '':
            m4_list_orders($pdo);
            break;

        case $method === 'GET' && preg_match('#^/(\d+)$#', $rest, $match) === 1:
            m4_show_order($pdo, (int) $match[1]);
            break;

        default:
            send_error(404, 'NOT_FOUND');
    }
} catch (PDOException $e) {
    send_error(500, 'SERVER_ERROR');
}
