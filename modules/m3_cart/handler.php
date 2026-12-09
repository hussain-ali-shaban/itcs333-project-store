<?php
declare(strict_types=1);

$rest = $GLOBALS['__route']['rest'] ?? '';
$method = http_method();

// Check authentication
if (empty($_SESSION['user_id'])) {
    send_error(401, 'AUTH_REQUIRED');
}

$userId = (int) $_SESSION['user_id'];
$pdo = db();

// Format a cart item
function formatCartItem(array $row): array
{
    $price = (float) $row['price'];
    $qty = (int) $row['qty'];

    return [
        'id' => (int) $row['id'],
        'product_id' => (int) $row['product_id'],
        'qty' => $qty,
        'unit_price' => $price,
        'subtotal' => round($price * $qty, 2)
    ];
}

// GET: Display user's cart
if ($method === 'GET' && $rest === '') {

    $stmt = $pdo->prepare(
        'SELECT c.id, c.product_id, c.qty, p.price
         FROM cart_items c
         JOIN products p ON c.product_id = p.id
         WHERE c.user_id = ?
         ORDER BY c.id'
    );

    $stmt->execute([$userId]);

    $items = array_map('formatCartItem', $stmt->fetchAll());

    $total = round(array_sum(
        array_column($items, 'subtotal')
    ), 2);

    send_json(200, [
        'data' => $items,
        'total' => $total
    ]);
}

// POST: Add a product
if ($method === 'POST' && $rest === '') {

    $body = json_body();

    $productId = filter_var(
        $body['product_id'] ?? null,
        FILTER_VALIDATE_INT
    );

    $qty = filter_var(
        $body['qty'] ?? null,
        FILTER_VALIDATE_INT
    );

    if (!$productId || $productId < 1) {
        send_error(422, 'VALIDATION', [
            'fields' => ['product_id' => 'required']
        ]);
    }

    if ($qty === false || $qty < 1) {
        send_error(422, 'VALIDATION', [
            'fields' => ['qty' => 'must be >= 1']
        ]);
    }

    $stmt = $pdo->prepare(
        'SELECT id, price FROM products WHERE id = ?'
    );

    $stmt->execute([$productId]);
    $product = $stmt->fetch();

    if (!$product) {
        send_error(404, 'PRODUCT_NOT_FOUND');
    }

    $id = db_insert_and_get_id($pdo, 'cart_items', [
        'user_id' => $userId,
        'product_id' => $productId,
        'qty' => $qty
    ]);

    send_json(201, formatCartItem([
        'id' => $id,
        'product_id' => $productId,
        'qty' => $qty,
        'price' => $product['price']
    ]));
}

// PATCH: Update quantity
if ($method === 'PATCH' &&
    preg_match('#^/(\d+)$#', $rest, $matches)) {

    $id = (int) $matches[1];
    $body = json_body();

    $qty = filter_var(
        $body['qty'] ?? null,
        FILTER_VALIDATE_INT
    );

    if ($qty === false || $qty < 1) {
        send_error(422, 'VALIDATION', [
            'fields' => ['qty' => 'must be >= 1']
        ]);
    }

    $stmt = $pdo->prepare(
        'SELECT c.id, c.product_id, p.price
         FROM cart_items c
         JOIN products p ON c.product_id = p.id
         WHERE c.id = ? AND c.user_id = ?'
    );

    $stmt->execute([$id, $userId]);
    $item = $stmt->fetch();

    if (!$item) {
        send_error(404, 'NOT_FOUND');
    }

    $stmt = $pdo->prepare(
        'UPDATE cart_items
         SET qty = ?
         WHERE id = ? AND user_id = ?'
    );

    $stmt->execute([$qty, $id, $userId]);

    $item['qty'] = $qty;

    send_json(200, formatCartItem($item));
}

// DELETE: Remove a cart item
if ($method === 'DELETE' &&
    preg_match('#^/(\d+)$#', $rest, $matches)) {

    $id = (int) $matches[1];

    $stmt = $pdo->prepare(
        'DELETE FROM cart_items
         WHERE id = ? AND user_id = ?'
    );

    $stmt->execute([$id, $userId]);

    if ($stmt->rowCount() === 0) {
        send_error(404, 'NOT_FOUND');
    }

    send_json(200, ['deleted' => true]);
}

send_error(404, 'NOT_FOUND');
