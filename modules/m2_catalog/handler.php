<?php
declare(strict_types=1);

/**
 * ITCS333 Project starter — m2_catalog handler (module under construction).
 * Implement the endpoints in contracts/ for your module.
 * The routing context is in $GLOBALS['__route'] ('area', 'rest', 'uri').
 * Use db() from src/db.php and the helpers in src/http.php.
 */

$rest = $GLOBALS['__route']['rest'] ?? '';
  if($rest === '/categories'){
    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, name FROM categories');
    $stmt->execute();
    $categories = $stmt->fetchAll();
    send_json(200,['data' => $categories]);
    }

    if($rest === '/products'){
        $categoryId = $_GET['category_id'] ?? null;
        $q = $_GET['q'] ?? null;
        $pdo = db();
        $sql = 'SELECT id, category_id,name,price,stock FROM products';

         if($categoryId !== null){
            $sql .= ' WHERE category_id = :category_id';
         } 
         if($q !== null){
            $sql .= ($categoryId !== null ? ' AND ':' WHERE ') . 'name LIKE :q';
         } 
         $stmt = $pdo->prepare($sql);
         $params = [];
         if($categoryId !== null){
            $params['category_id']=$categoryId;
         }
         if($q !==null){
            $params['q']= '%' . $q . '%';
         }
         $stmt->execute($params);
        $products = $stmt->fetchAll();
        send_json(200, ['data' => $products]);}
   if(strpos($rest, '/products/') === 0){
    $id = substr($rest, strlen('/products/'));

    $pdo = db();

    $stmt = $pdo->prepare('SELECT id, category_id, name, price, stock FROM products WHERE id = :id');
    $stmt->execute(['id' => $id]);

    $product = $stmt->fetch();

    if($product === false){
        send_error(404, 'NOT_FOUND');
    }

    send_json(200, $product);
}
    

// TODO: implement your module's endpoints here (see contracts/).

send_error(501, 'NOT_IMPLEMENTED', ['module' => 'm2_catalog', 'rest' => $rest]);
