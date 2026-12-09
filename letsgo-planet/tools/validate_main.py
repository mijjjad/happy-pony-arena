import sys
from tools.validate import validate
if __name__ == '__main__':
    p = sys.argv[1] if len(sys.argv) > 1 else '/tmp/wolf.glb'
    info, probs, g, b = validate(p)
