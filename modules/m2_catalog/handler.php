<?php
declare(strict_types=1);

/**
 * m2_catalog handler — read-only product catalog (see contracts/catalog.md).
 * Routes: GET /categories, GET /products (?category_id, ?q), GET /products/{id}
 */

$rest = $GLOBALS['__route']['rest'] ?? '';

// GET /api/catalog/categories
if ($rest === '/categories') {
    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, name FROM categories ORDER BY id');
    $stmt->execute();
    send_json(200, ['data' => $stmt->fetchAll()]);
}

// GET /api/catalog/products  (optional ?category_id=N and ?q=text)
if ($rest === '/products') {
    $categoryId = $_GET['category_id'] ?? null;
    $q = $_GET['q'] ?? null;

    $sql = 'SELECT id, category_id, name, price, stock FROM products';
    $where = [];
    $params = [];

    if ($categoryId !== null && $categoryId !== '') {
        $where[] = 'category_id = :category_id';
        $params['category_id'] = $categoryId;
    }
    if ($q !== null && $q !== '') {
        $where[] = 'name LIKE :q';
        $params['q'] = '%' . $q . '%';
    }
    if ($where) {
        $sql .= ' WHERE ' . implode(' AND ', $where);
    }
    $sql .= ' ORDER BY id';

    $pdo = db();
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    send_json(200, ['data' => $stmt->fetchAll()]);
}

// GET /api/catalog/products/{id}
if (strpos($rest, '/products/') === 0) {
    $id = substr($rest, strlen('/products/'));

    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, category_id, name, price, stock FROM products WHERE id = :id');
    $stmt->execute(['id' => $id]);
    $product = $stmt->fetch();

    if ($product === false) {
        send_error(404, 'NOT_FOUND');
    }
    send_json(200, $product);
}

send_error(404, 'NOT_FOUND', ['module' => 'm2_catalog', 'rest' => $rest]);