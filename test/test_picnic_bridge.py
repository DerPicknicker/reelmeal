import unittest

from python_picnic_api2.models.cart import Cart

from picnic.bridge import cart_contents


def article(product_id, quantity=None, unavailable=False):
    decorators = []
    if quantity is not None:
        decorators.append({"type": "QUANTITY", "quantity": quantity})
    if unavailable:
        decorators.append({"type": "UNAVAILABLE"})
    return {"type": "ORDER_ARTICLE", "id": product_id, "decorators": decorators}


def cart(total, *articles):
    return Cart.from_api({
        "id": "shopping_cart",
        "total_count": total,
        "items": [{"type": "ORDER_LINE", "items": [item]} for item in articles],
    })


class CartCountsTest(unittest.TestCase):
    def test_unavailable_only_cart(self):
        self.assertEqual(cart_contents(cart(0, article("sold-out", 2, unavailable=True))),
                         {"counts": {"sold-out": 2}, "unavailable": ["sold-out"]})

    def test_mixed_cart_and_implicit_single_pack(self):
        self.assertEqual(cart_contents(cart(3, article("milk", 2), article("milk"),
                                          article("sold-out", 4, unavailable=True))),
                         {"counts": {"milk": 3, "sold-out": 4}, "unavailable": ["sold-out"]})

    def test_available_quantity_mismatch_still_fails(self):
        with self.assertRaisesRegex(ValueError, "Unrecognised cart quantities"):
            cart_contents(cart(3, article("milk", 2), article("sold-out", 1, unavailable=True)))


if __name__ == "__main__":
    unittest.main()
