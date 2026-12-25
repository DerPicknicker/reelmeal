"""One Picnic operation per invocation. Credentials travel through stdin."""
import json
import sys
from functools import partial

from python_picnic_api2 import PicnicAPI
from python_picnic_api2.exceptions import PicnicAPIError, PicnicParseError
from python_picnic_api2.session import Picnic2FAError, Picnic2FARequired, PicnicAuthError
from requests.exceptions import RequestException


def cart_counts(cart):
    if cart.id != "shopping_cart":
        raise ValueError("Unexpected cart")
    counts = {}
    for line in cart.items:
        for article in line.items:
            if not article.id:
                raise ValueError("Missing product ID")
            quantity = next((d.quantity for d in article.decorators if d.type == "QUANTITY"), None)
            if quantity is None:
                quantity = article.raw.get("quantity", 1)
            if not isinstance(quantity, int) or quantity < 1:
                raise ValueError("Invalid cart quantity")
            counts[article.id] = counts.get(article.id, 0) + quantity
    if cart.total_count is not None and cart.total_count != sum(counts.values()):
        raise ValueError("Unrecognised cart quantities")
    return counts


def run(request):
    client = PicnicAPI(country_code=request["country"], auth_token=request.get("token"),
                       device_id=request.get("device"))
    client.session.request = partial(client.session.request, timeout=(5, 12))
    action = request["action"]

    if action == "login":
        try:
            client.login(request["email"], request["password"])
        except Picnic2FARequired:
            client.generate_2fa_code(request["channel"])
            return {"challenge": True, "token": client.session.auth_token, "device": client.device_id}
    if action == "resend":
        client.generate_2fa_code(request["channel"])
        return {"challenge": True, "token": client.session.auth_token, "device": client.device_id}
    if action == "verify":
        client.verify_2fa_code(request["code"])
    if action in ("login", "verify"):
        user = client.get_user()
        if not client.session.auth_token or not user.user_id:
            raise PicnicAuthError("Missing account")
        return {"account": user.user_id, "token": client.session.auth_token, "device": client.device_id}

    if action == "search":
        result = client.search(request["query"])
        products = [{"id": item.id, "name": item.name, "size": item.unit_quantity,
                     "sizeHint": item.unit_quantity_sub, "maxCount": item.max_count,
                     "price": item.display_price} for item in result.items if item.id and item.name]
        return {"products": products[:30], "token": client.session.auth_token}

    if action == "add":
        cart = client.add_product(request["id"], request["count"])
    elif action == "remove":
        cart = client.remove_product(request["id"], request["count"])
    else:
        cart = client.get_cart()
    return {"counts": cart_counts(cart), "token": client.session.auth_token}


def main():
    request = json.load(sys.stdin)
    try:
        result = run(request)
    except Picnic2FAError:
        result = {"error": "invalidCode" if request["action"] == "verify" else "remote"}
    except PicnicAuthError:
        result = {"error": "auth"}
    except (PicnicAPIError, PicnicParseError, RequestException, ValueError):
        result = {"error": "remote"}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
