<?php
declare(strict_types=1);

/**
 * m5_admin — product CRUD and sales report (see contracts/admin.md).
 * Every endpoint is for admins only.
 */

$rest = $GLOBALS['__route']['rest'] ?? '';
$method = http_method();
$pdo = db();

/** Stop unless the session user is an admin. Returns the admin's id. */
function admin_require(PDO $pdo): int
{
    // The contract asks for 403 for anyone who is not an admin.
    $userId = (int) ($_SESSION['user_id'] ?? 0);
    $stmt = $pdo->prepare('SELECT is_admin FROM users WHERE id = ?');
    $stmt->execute([$userId]);
    if ((int) $stmt->fetchColumn() !== 1) {
        send_error(403, 'FORBIDDEN');
    }
    return $userId;
}

function admin_find_product(PDO $pdo, int $id): ?array
{
    $stmt = $pdo->prepare('SELECT id, category_id, name, price, stock FROM products WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        return null;
    }
    // Cast so the JSON has numbers, not strings.
    return [
        'id' => (int) $row['id'],
        'category_id' => (int) $row['category_id'],
        'name' => $row['name'],
        'price' => (float) $row['price'],
        'stock' => (int) $row['stock'],
    ];
}

/** Validate the request body. Stops with 422, or returns clean values. */
function admin_product_input(PDO $pdo, array $body): array
{
    $errors = [];

    $name = is_string($body['name'] ?? null) ? trim($body['name']) : '';
    if ($name === '') {
        $errors['name'] = 'required';
    }

    $price = $body['price'] ?? null;
    if (!is_numeric($price) || $price < 0) {
        $errors['price'] = 'must be a number >= 0';
    }

    $stock = filter_var($body['stock'] ?? 0, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);
    if ($stock === false) {
        $errors['stock'] = 'must be an integer >= 0';
    }

    $categoryId = filter_var($body['category_id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if ($categoryId !== false) {
        $stmt = $pdo->prepare('SELECT id FROM categories WHERE id = ?');
        $stmt->execute([$categoryId]);
        if (!$stmt->fetch()) {
            $categoryId = false;
        }
    }
    if ($categoryId === false) {
        $errors['category_id'] = 'must be an existing category';
    }

    if ($errors) {
        send_error(422, 'VALIDATION', ['fields' => $errors]);
    }

    return [
        'category_id' => $categoryId,
        'name' => $name,
        'price' => (float) $price,
        'stock' => $stock,
    ];
}

/** Record what the admin did. */
function admin_log_action(PDO $pdo, int $adminId, string $action): void
{
    db_insert_and_get_id($pdo, 'admin_log', [
        'admin_id' => $adminId,
        'action' => $action,
        'created_at' => gmdate('Y-m-d\TH:i:s\Z'),
    ]);
}

// POST /api/admin/products
if ($method === 'POST' && $rest === '/products') {
    $adminId = admin_require($pdo);
    $data = admin_product_input($pdo, json_body());
    $id = db_insert_and_get_id($pdo, 'products', $data);
    admin_log_action($pdo, $adminId, "create product {$id}");
    send_json(201, admin_find_product($pdo, $id));
}

// PUT or DELETE /api/admin/products/{id}
if (($method === 'PUT' || $method === 'DELETE') && preg_match('#^/products/(\d+)$#', $rest, $match)) {
    $adminId = admin_require($pdo);
    $id = (int) $match[1];
    if (admin_find_product($pdo, $id) === null) {
        send_error(404, 'NOT_FOUND');
    }

    if ($method === 'PUT') {
        $data = admin_product_input($pdo, json_body());
        $stmt = $pdo->prepare('UPDATE products SET category_id = ?, name = ?, price = ?, stock = ? WHERE id = ?');
        $stmt->execute([$data['category_id'], $data['name'], $data['price'], $data['stock'], $id]);
        admin_log_action($pdo, $adminId, "update product {$id}");
        send_json(200, admin_find_product($pdo, $id));
    }

    try {
        $stmt = $pdo->prepare('DELETE FROM products WHERE id = ?');
        $stmt->execute([$id]);
    } catch (PDOException $e) {
        // A cart or an order still points at this product (foreign key).
        send_error(409, 'PRODUCT_IN_USE');
    }
    admin_log_action($pdo, $adminId, "delete product {$id}");
    send_json(200, ['deleted' => true]);
}

// GET /api/admin/reports/sales
if ($method === 'GET' && $rest === '/reports/sales') {
    admin_require($pdo);
    $rows = $pdo->query('SELECT order_id, user_id, total, created_at FROM v_sales ORDER BY order_id')->fetchAll();

    $data = [];
    $revenue = 0.0;
    foreach ($rows as $row) {
        $data[] = [
            'order_id' => (int) $row['order_id'],
            'user_id' => (int) $row['user_id'],
            'total' => (float) $row['total'],
            'created_at' => $row['created_at'],
        ];
        $revenue += (float) $row['total'];
    }
    send_json(200, ['data' => $data, 'revenue' => round($revenue, 2)]);
}

send_error(404, 'NOT_FOUND');
